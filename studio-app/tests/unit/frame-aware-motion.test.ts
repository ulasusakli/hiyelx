import { describe, expect, it } from "vitest";
import { createDefaultComponentFrame, type RobotConfig } from "@hiyelx/config-engine";
import {
  applyTargetFrameToChain,
  buildKinematicChainFromRobotConfig,
  getDefaultJointPositions,
  getDefaultTargetFrameId,
  listControllableTargetFrames,
  planTaskSequence,
  resolveMachineFrameTree,
  solveFk,
  solveIk,
} from "@hiyelx/kinematics-engine";

function makeFrameMotionConfig(): RobotConfig {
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
          parent: "arm-1",
          translation: { x: 0, y: 0, z: 196 },
          orientation: {
            type: "ov_degrees",
            value: { x: 0, y: 0, z: 1, th: 0 },
          },
          geometry: {
            type: "box",
            x: 70,
            y: 90,
            z: 120,
          },
        },
        settings: {
          min_aperture_m: 0.0,
          max_aperture_m: 0.08,
          max_force_n: 40.0,
          grab_delay_ms: 250,
        },
      },
      {
        id: "safety-column",
        category: "spatial",
        model: "sim.range_sensor",
        depends_on: [],
        frame: {
          parent: "world",
          translation: { x: 360, y: 0, z: 240 },
          orientation: {
            type: "ov_degrees",
            value: { x: 0, y: 0, z: 1, th: 0 },
          },
          geometry: {
            type: "box",
            x: 120,
            y: 120,
            z: 480,
          },
        },
        settings: {
          max_range_m: 4.0,
        },
      },
    ],
  };
}

describe("v1.24 TypeScript Frame-Aware Motion Planning (TCP offset + frame.geometry obstacles)", () => {
  it("lists controllable frames, applies exact +196 mm gripper offset to FK/IK, and preserves geometry radius", () => {
    const config = makeFrameMotionConfig();
    const baseChain = buildKinematicChainFromRobotConfig(config);
    expect(baseChain).not.toBeNull();
    if (!baseChain) return;

    const frames = listControllableTargetFrames(config, baseChain);
    expect(frames.map((f) => f.id)).toEqual(["arm-1", "gripper-1"]);
    expect(getDefaultTargetFrameId(frames)).toBe("gripper-1");
    expect(frames[1]?.offsetFromFlangeMm).toEqual([0, 0, 196]);
    expect(frames[1]?.attachedGeometryRadiusM).toBeCloseTo(0.06, 5);

    const flangeApplied = applyTargetFrameToChain(baseChain, config, "arm-1");
    const gripperApplied = applyTargetFrameToChain(baseChain, config, "gripper-1");

    const zeroJoints = Object.fromEntries(baseChain.joints.map((j) => [j.name, 0]));
    const flangeFk = solveFk(flangeApplied.chain, zeroJoints);
    const gripperFk = solveFk(gripperApplied.chain, zeroJoints);
    expect(gripperFk.z - flangeFk.z).toBeCloseTo(0.196, 4);

    // Solve IK directly for gripper-1 tip in world coordinates
    const goal = { x: -0.22, y: 0.28, z: 0.48 };
    const ik = solveIk(gripperApplied.chain, goal, zeroJoints, { avoidCollision: true });
    expect(ik.converged).toBe(true);
    const err = Math.hypot(
      ik.achievedPose.x - goal.x,
      ik.achievedPose.y - goal.y,
      ik.achievedPose.z - goal.z,
    );
    expect(err).toBeLessThan(0.005);

    // Bare flange at those same joints must differ by the 196 mm gripper offset
    const flangeAtIk = solveFk(flangeApplied.chain, ik.joints);
    const tipSeparation = Math.hypot(
      ik.achievedPose.x - flangeAtIk.x,
      ik.achievedPose.y - flangeAtIk.y,
      ik.achievedPose.z - flangeAtIk.z,
    );
    expect(tipSeparation).toBeCloseTo(0.196, 3);
  });

  it("plans a collision-free 50 Hz trajectory for gripper-1 while avoiding static frame.geometry obstacles", () => {
    const config = makeFrameMotionConfig();
    const baseChain = buildKinematicChainFromRobotConfig(config);
    expect(baseChain).not.toBeNull();
    if (!baseChain) return;

    const { chain: gripperChain, targetFrame } = applyTargetFrameToChain(
      baseChain,
      config,
      "gripper-1",
    );
    const tree = resolveMachineFrameTree(config, baseChain);
    expect(tree.plannerObstacles.length).toBe(1);
    expect(tree.plannerObstacles[0]?.id).toBe("frame-geom-safety-column");

    const baseQ = getDefaultJointPositions(gripperChain);
    const j0 = gripperChain.joints[0]!.name;
    const stepA = {
      id: "s1",
      name: "Left",
      joints: {
        ...baseQ,
        [j0]: -1.1,
      },
      action: "move" as const,
      gripperApertureM: 0.08,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.7,
      space: "joint" as const,
      targetObjectId: null,
    };
    const stepB = {
      ...stepA,
      id: "s2",
      name: "Front-Left",
      joints: {
        ...baseQ,
        [j0]: -0.65,
      },
    };

    const outcome = planTaskSequence(gripperChain, [stepA, stepB], {
      profile: "s_curve",
      defaultSpace: "joint",
      maxSpeed: 0.7,
      maxJerkScale: 0.85,
      dtS: 0.02,
      avoidCollision: true,
      obstacles: tree.plannerObstacles,
      autoRrtAvoidance: true,
      seed: 42,
      enableChompSmoothing: true,
      attachedPayload: {
        name: "gripper-1 (Frame Geometry)",
        radiusM: targetFrame.attachedGeometryRadiusM,
        offsetZM: 0,
      },
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.report.passed).toBe(true);
    }
  });
});
