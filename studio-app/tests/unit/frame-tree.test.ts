import { describe, expect, it } from "vitest";
import {
  createDefaultComponentFrame,
  patchRobotConfigYamlRoundTrip,
  validateRobotConfigYaml,
  type RobotConfig,
} from "@hiyelx/config-engine";
import {
  buildKinematicChainFromRobotConfig,
  orientationVectorDegreesToMat3,
  resolveMachineFrameTree,
  solveFk,
} from "@hiyelx/kinematics-engine";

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
});
