import { describe, expect, it } from "vitest";
import {
  createDefaultComponentFrame,
  patchRobotConfigYamlRoundTrip,
  validateRobotConfigYaml,
  type RobotConfig,
} from "@hiyelx/config-engine";
import {
  applyTargetFrameToChain,
  buildKinematicChainFromRobotConfig,
  listControllableTargetFrames,
  orientationVectorDegreesToMat3,
  resolveMachineFrameTree,
  solveFk,
} from "@hiyelx/kinematics-engine";
import { evaluateDynamicWorld } from "../../features/simulation/sceneTypes.ts";

function makeComposableArmGripperConfig(gripperParent: "world" | "arm-1", zMm: number): RobotConfig {
  return {
    schema_version: "2",
    backend: "sim",
    physics_engine: "kinematic",
    robot: {
      id: "palletizer-101",
      name: "Palletizer 101",
      version: "1.0.0",
    },
    runtime: {
      tick_rate_hz: 50,
      log_level: "INFO",
      history_retention_days: 7,
    },
    components: [
      {
        id: "arm-1",
        category: "actuator",
        model: "sim.arm",
        depends_on: [],
        frame: createDefaultComponentFrame("world"),
        settings: {
          "arm-model": "discobolus-a6",
          "simulate-time": true,
          speed: 1.5,
        },
      },
      {
        id: "gripper-1",
        category: "actuator",
        model: "sim.gripper",
        depends_on: [],
        frame: {
          parent: gripperParent,
          translation: { x: 0, y: 0, z: zMm },
          orientation: {
            type: "ov_degrees",
            value: { th: 0, x: 0, y: 0, z: 1 },
          },
        },
        settings: {
          grab_delay_ms: 250,
          min_aperture_m: 0.0,
          max_aperture_m: 0.08,
          max_force_n: 30.0,
        },
      },
    ],
  };
}

describe("v1.22 SE(3) Component Frame Tree (World -> Arm -> Gripper)", () => {
  it("converts ov_degrees orientation vectors accurately into orthonormal right-handed 3x3 matrices", () => {
    const id = orientationVectorDegreesToMat3({ x: 0, y: 0, z: 1, th: 0 });
    expect(id[0][0]).toBeCloseTo(1, 6);
    expect(id[1][1]).toBeCloseTo(1, 6);
    expect(id[2][2]).toBeCloseTo(1, 6);

    const rot90 = orientationVectorDegreesToMat3({ x: 0, y: 0, z: 1, th: 90 });
    expect(rot90[0][0]).toBeCloseTo(0, 6);
    expect(rot90[0][1]).toBeCloseTo(-1, 6);
    expect(rot90[1][0]).toBeCloseTo(1, 6);

    // Pointing local +Z along +X
    const alignX = orientationVectorDegreesToMat3({ x: 1, y: 0, z: 0, th: 0 });
    expect(alignX[0][2]).toBeCloseTo(1, 6);
    expect(alignX[1][2]).toBeCloseTo(0, 6);
    expect(alignX[2][2]).toBeCloseTo(0, 6);
  });

  it("places unparented gripper at world (0,0,0) and dynamically attaches it to moving arm flange at z=+196mm once parented to arm-1", () => {
    // 1. Before attaching: both arm-1 and gripper-1 sit directly under World at (0, 0, 0)
    const unattachedCfg = makeComposableArmGripperConfig("world", 0);
    const unattachedChain = buildKinematicChainFromRobotConfig(unattachedCfg);
    expect(unattachedChain).not.toBeNull();
    expect(unattachedChain?.joints.length).toBe(6);
    expect(unattachedChain?.gripper).toBeNull();

    const treeBefore = resolveMachineFrameTree(unattachedCfg, unattachedChain, {});
    expect(treeBefore.worldTree.map((b) => b.id)).toEqual(["arm-1", "gripper-1"]);
    const gBefore = treeBefore.nodeById.get("gripper-1")!;
    expect(gBefore.parentId).toBe("world");
    expect(gBefore.attachedToArmTip).toBe(false);
    expect(gBefore.worldPositionM).toEqual([0, 0, 0]);

    // 2. After attaching: parent = "arm-1", z = 196 mm -> gripper nests under arm-1 and rides its wrist!
    const attachedCfg = makeComposableArmGripperConfig("arm-1", 196);
    const attachedChain = buildKinematicChainFromRobotConfig(attachedCfg);
    expect(attachedChain).not.toBeNull();
    expect(attachedChain?.gripper?.id).toBe("gripper-1");

    const qPose = { shoulder_pan: 0.65, shoulder_lift: 0.35, elbow_flex: -0.4 };
    const fk = solveFk(attachedChain!, qPose);
    const treeAfter = resolveMachineFrameTree(attachedCfg, attachedChain, qPose);

    expect(treeAfter.worldTree.map((b) => b.id)).toEqual(["arm-1"]);
    expect(treeAfter.worldTree[0]?.children.map((c) => c.id)).toEqual(["gripper-1"]);

    const gAfter = treeAfter.nodeById.get("gripper-1")!;
    expect(gAfter.parentId).toBe("arm-1");
    expect(gAfter.attachedToArmTip).toBe(true);
    // Exact distance from arm flange (fk.x/y/z) to gripper frame MUST equal 0.196 m!
    const dx = gAfter.worldPositionM[0] - fk.x;
    const dy = gAfter.worldPositionM[1] - fk.y;
    const dz = gAfter.worldPositionM[2] - fk.z;
    expect(Math.hypot(dx, dy, dz)).toBeCloseTo(0.196, 5);
  });

  it("converts static world-attached frame collision geometries into Motion Planner obstacles and round-trips frame YAML", () => {
    const baseCfg = makeComposableArmGripperConfig("arm-1", 196);
    const cfgWithTable: RobotConfig = {
      ...baseCfg,
      components: [
        ...baseCfg.components,
        {
          id: "pedestal_guard",
          category: "spatial",
          model: "sim.range_sensor",
          depends_on: [],
          frame: {
            parent: "world",
            translation: { x: 350, y: 0, z: 120 },
            orientation: { type: "ov_degrees", value: { th: 0, x: 0, y: 0, z: 1 } },
            geometry: { type: "box", x: 140, y: 200, z: 240 },
          },
          settings: { min_range_m: 0.02, max_range_m: 4.0, fov_deg: 15.0 },
        },
      ],
    };

    const tree = resolveMachineFrameTree(cfgWithTable);
    expect(tree.plannerObstacles.length).toBe(1);
    expect(tree.plannerObstacles[0]?.position).toEqual([0.35, 0, 0.12]);
    expect(tree.plannerObstacles[0]?.sizeXyz).toEqual([0.14, 0.2, 0.24]);

    const yamlOut = patchRobotConfigYamlRoundTrip("", cfgWithTable);
    const reparsed = validateRobotConfigYaml(yamlOut);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.config?.components[1]?.frame?.parent).toBe("arm-1");
    expect(reparsed.config?.components[1]?.frame?.translation.z).toBe(196);
    expect(reparsed.config?.components[2]?.frame?.geometry?.type).toBe("box");
  });

  it("keeps discrete 6-DOF mobile manipulator frames, gripper, and chassis locked to basePose2D with authored geometry parity and zero self-obstacles", () => {
    const orionYaml = `schema_version: "2"
backend: sim
physics_engine: mujoco
robot:
  id: orion-m6-logistics
  name: Orion M6 Mobile Logistics
  version: "1.0.0"
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 7
components:
  - id: chassis_imu
    category: spatial
    model: sim.imu
    depends_on: []
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 140 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 560, y: 420, z: 200 }
    settings: {}
  - id: wheel_left
    category: actuator
    model: sim.bldc
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 0, y: 210, z: -45 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 180, y: 55, z: 180 }
    settings: { wheel_radius_m: 0.095, max_rpm: 120 }
  - id: wheel_right
    category: actuator
    model: sim.bldc
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 0, y: -210, z: -45 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 180, y: 55, z: 180 }
    settings: { wheel_radius_m: 0.095, max_rpm: 120 }
  - id: safety_lidar
    category: spatial
    model: sim.range_sensor
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 230, y: 0, z: 120 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 80, y: 80, z: 65 }
    settings: { min_range_m: 0.08, max_range_m: 8.0, fov_deg: 270 }
  - id: arm_waist
    category: actuator
    model: sim.servo
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 90, y: 0, z: 120 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 110, y: 110, z: 95 }
    settings: { min_angle_deg: -170, max_angle_deg: 170, max_speed_deg_per_s: 150, max_torque_nm: 28 }
  - id: arm_shoulder
    category: actuator
    model: sim.servo
    depends_on: [arm_waist]
    frame:
      parent: arm_waist
      translation: { x: 0, y: 0, z: 110 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -115, max_angle_deg: 115, max_speed_deg_per_s: 130, max_torque_nm: 34 }
  - id: arm_elbow
    category: actuator
    model: sim.servo
    depends_on: [arm_shoulder]
    frame:
      parent: arm_shoulder
      translation: { x: 0, y: 0, z: 260 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -135, max_angle_deg: 135, max_speed_deg_per_s: 160, max_torque_nm: 24 }
  - id: arm_forearm_roll
    category: actuator
    model: sim.servo
    depends_on: [arm_elbow]
    frame:
      parent: arm_elbow
      translation: { x: 0, y: 0, z: 195 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -180, max_angle_deg: 180, max_speed_deg_per_s: 200, max_torque_nm: 14 }
  - id: arm_wrist_pitch
    category: actuator
    model: sim.servo
    depends_on: [arm_forearm_roll]
    frame:
      parent: arm_forearm_roll
      translation: { x: 0, y: 0, z: 95 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -120, max_angle_deg: 120, max_speed_deg_per_s: 200, max_torque_nm: 12 }
  - id: arm_wrist_yaw
    category: actuator
    model: sim.servo
    depends_on: [arm_wrist_pitch]
    frame:
      parent: arm_wrist_pitch
      translation: { x: 0, y: 0, z: 75 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -180, max_angle_deg: 180, max_speed_deg_per_s: 240, max_torque_nm: 8 }
  - id: tool_gripper
    category: actuator
    model: sim.gripper
    depends_on: [arm_wrist_yaw]
    frame:
      parent: arm_wrist_yaw
      translation: { x: 0, y: 0, z: 115 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 90, y: 50, z: 110 }
    settings: { min_aperture_m: 0.0, max_aperture_m: 0.088, max_force_n: 40 }
`;
    const parsed = validateRobotConfigYaml(orionYaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const chain = buildKinematicChainFromRobotConfig(parsed.config)!;
    expect(chain.archetype).toBe("mobile_manipulator");
    // Authored chassis (0,0,0.14) + arm_waist (0.09,0,0.12) = (0.09, 0, 0.26)
    expect(chain.joints[0]?.originXyz).toEqual([0.09, 0, 0.26]);
    expect(chain.joints[2]?.originXyz).toEqual([0, 0, 0.26]);
    expect(chain.toolOffsetXyz).toEqual([0, 0, 0]);
    expect(chain.mobileBase?.trackWidthM).toBeCloseTo(0.42, 4);

    // Controllable target frames expose tool_gripper with exact +115 mm offset (no double shift)
    const frames = listControllableTargetFrames(parsed.config, chain);
    expect(frames.map((f) => f.id)).toEqual(["tool0", "tool_gripper"]);
    const applied = applyTargetFrameToChain(chain, parsed.config, "tool_gripper");
    expect(applied.chain.joints[0]?.originXyz).toEqual([0.09, 0, 0.26]);
    expect(applied.chain.toolOffsetXyz).toEqual([0, 0, 0.115]);

    // Resolving Frame Tree at displaced mobile base (0.80, 0.20, 0) moves chassis, lidar, AND tool_gripper!
    const tree = resolveMachineFrameTree(parsed.config, chain, {}, { x: 0.8, y: 0.2, theta: 0 });
    expect(tree.plannerObstacles).toHaveLength(0);
    expect(tree.attachedGripperNode?.id).toBe("tool_gripper");
    expect(tree.nodeById.get("arm_waist")?.isArticulatedRigPart).toBe(true);
    expect(tree.nodeById.get("wheel_left")?.isArticulatedRigPart).toBe(true);
    expect(tree.nodeById.get("chassis_imu")?.attachedToMobileBase).toBe(true);
    expect(tree.nodeById.get("chassis_imu")?.worldPositionM[0]).toBeCloseTo(0.8, 5);
    expect(tree.nodeById.get("safety_lidar")?.worldPositionM[0]).toBeCloseTo(1.03, 5);
    expect(tree.nodeById.get("tool_gripper")?.attachedToArmTip).toBe(true);
    expect(tree.nodeById.get("tool_gripper")?.worldPositionM[0]).toBeCloseTo(0.89, 5);
    expect(tree.nodeById.get("tool_gripper")?.worldPositionM[1]).toBeCloseTo(0.2, 5);
    // 0.26 + 0.11 + 0.26 + 0.195 + 0.095 + 0.075 + 0.115 = 1.11 m
    expect(tree.nodeById.get("tool_gripper")?.worldPositionM[2]).toBeCloseTo(1.11, 5);

    // Floor-anchored conveyor (z = 0, height = 0.36) places conveyor-bound workpiece at z = 0.36 + halfH
    // and free mobile-arena workpieces beyond 1.4 m are NOT clamped.
    const worldEval = evaluateDynamicWorld(0, {
      conveyors: [
        {
          id: "conv-infeed",
          name: "Infeed Conveyor",
          position: [1.35, 0, 0],
          lengthM: 0.72,
          widthM: 0.22,
          heightM: 0.36,
          yawDeg: 90,
          running: false,
          speedMps: 0.05,
          accelMps2: 0,
          maxSpeedMps: 0.4,
          loopRespawn: true,
        },
      ],
      workpieces: [
        {
          id: "parcel-belt",
          name: "Belt Parcel",
          shape: "box",
          position: [1.35, 0, 0.39],
          velocity: [0, 0, 0],
          acceleration: [0, 0, 0],
          sizeM: 0.06,
          sizeXyz: [0.06, 0.06, 0.06],
          massKg: 0.3,
          color: "#eab308",
          conveyorId: "conv-infeed",
          beltOffsetM: 0,
        },
        {
          id: "parcel-far",
          name: "Far Shelf Parcel",
          shape: "cube",
          position: [2.25, -0.85, 0.42],
          velocity: [0, 0, 0],
          acceleration: [0, 0, 0],
          sizeM: 0.06,
          massKg: 0.3,
          color: "#2563eb",
          conveyorId: null,
          beltOffsetM: 0,
        },
      ],
      obstacles: [],
      dropZone: [1.8, 0, 0.36],
    });
    expect(worldEval.workpieces[0]?.worldPos[2]).toBeCloseTo(0.39, 5);
    expect(worldEval.workpieces[1]?.worldPos[0]).toBeCloseTo(2.25, 5);
  });
});
