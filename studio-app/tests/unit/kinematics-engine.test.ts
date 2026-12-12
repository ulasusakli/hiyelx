import { describe, expect, it } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import {
  DEFAULT_CONTROL_TUNING,
  SAMPLE_MOTION_ROUTES,
  analyzePose,
  buildIntermediateViaStep,
  buildKinematicChainFromRobotConfig,
  buildPolicyEpisodeExport,
  computeCrossBranchClearance,
  computeForwardKinematicsFrames,
  computeToolRelativeTarget,
  extractKinematicGroupsFromRobotConfig,
  generateMotionPythonCode,
  generatePickAndPlaceSequence,
  generateSampleMotionRoute,
  getDefaultJointPositions,
  getNamedPosePresets,
  getPresetKinematicChain,
  planCollisionFreeJointPath,
  planTaskSequence,
  planTrajectory,
  simulateClosedLoopControl,
  solveFk,
  solveIk,
} from "@hiyelx/kinematics-engine";

describe("v1.0 Faz 2 Pro @hiyelx/kinematics-engine", () => {
  it.each(["4-dof-arm", "6-dof-arm"] as const)(
    "solves FK/IK round-trip with manipulability and clearance metrics for %s",
    (template) => {
      const chain = getPresetKinematicChain(template);
      const seed: Record<string, number> = {};
      for (const j of chain.joints) {
        seed[j.name] = j.limit.lowerRad + 0.35 * (j.limit.upperRad - j.limit.lowerRad);
      }
      const target = solveFk(chain, seed);
      const ik = solveIk(chain, target, getDefaultJointPositions(chain), { avoidCollision: true });
      expect(ik.converged).toBe(true);
      expect(ik.reachable).toBe(true);
      expect(ik.selfCollision).toBe(false);
      expect(ik.positionErrorM).toBeLessThan(0.002);
      expect(ik.manipulability).toBeGreaterThan(0);
      expect(ik.minClearanceMm).toBeGreaterThan(20);

      const diag = analyzePose(chain, ik.joints);
      expect(diag.conditionNumber).toBeGreaterThanOrEqual(1);
    },
  );

  it("plans 50 Hz trajectories for s_curve, smooth, and trapezoidal profiles with pre-flight report", () => {
    const chain = getPresetKinematicChain("4-dof-arm");
    const wp1 = { base_yaw: 0.4, shoulder_pitch: 0.9, elbow_pitch: 0.6, wrist_pitch: 0.5 };
    const wp2 = { base_yaw: 2.0, shoulder_pitch: 1.9, elbow_pitch: 1.5, wrist_pitch: 1.8 };

    for (const profile of ["s_curve", "smooth", "trapezoidal"] as const) {
      const result = planTrajectory(chain, [wp1, wp2], { profile, maxSpeed: 0.6 });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.trajectory.sampleRateHz).toBe(50);
        expect(result.trajectory.dtS).toBe(0.02);
        expect(result.trajectory.points.length).toBeGreaterThan(5);
        expect(result.report.passed).toBe(true);
        expect(result.report.gates).toHaveLength(4);
      }
    }

    const outOfRange = planTrajectory(chain, [wp1, { ...wp2, shoulder_pitch: 9.0 }]);
    expect(outOfRange.ok).toBe(false);
    if (!outOfRange.ok) {
      expect(outOfRange.code).toBe("limit");
    }

    const code = generateMotionPythonCode(chain, [wp1, wp2], "s_curve", 0.65, "cartesian");
    expect(code).toContain("HIYELXSolver.from_project");
    expect(code).toContain("plan_cartesian_path");
    expect(code).toContain("planner.analyze(trajectory)");
    expect(code.toLowerCase()).not.toContain("pinocchio");
    expect(code.toLowerCase()).not.toContain("scipy");
  });

  it("builds a live 3-DOF chain from active robot.yaml, plans Pick & Place with via-points, runs control theory laws, and exports a Robotics-AI episode", () => {
    const yaml3Dof = [
      'schema_version: "2"',
      'backend: "sim"',
      'physics_engine: "kinematic"',
      "robot:",
      '  id: "hiyelx-3dof-arm"',
      '  name: "HIYELX 3-DOF Arm"',
      "components:",
      '  - id: "base_yaw"',
      '    category: "actuator"',
      '    model: "sim.servo"',
      "    settings:",
      "      min_angle_deg: -160",
      "      max_angle_deg: 160",
      "      max_speed_deg_per_s: 240",
      "      max_torque_nm: 1.4",
      '  - id: "shoulder_pitch"',
      '    category: "actuator"',
      '    model: "sim.servo"',
      '    depends_on: ["base_yaw"]',
      "    settings:",
      "      min_angle_deg: -90",
      "      max_angle_deg: 90",
      "      max_speed_deg_per_s: 200",
      "      max_torque_nm: 1.4",
      '  - id: "elbow_pitch"',
      '    category: "actuator"',
      '    model: "sim.servo"',
      '    depends_on: ["shoulder_pitch"]',
      "    settings:",
      "      min_angle_deg: -120",
      "      max_angle_deg: 120",
      "      max_speed_deg_per_s: 180",
      "      max_torque_nm: 1.0",
      '  - id: "end_gripper"',
      '    category: "actuator"',
      '    model: "sim.gripper"',
      '    depends_on: ["elbow_pitch"]',
      "    settings:",
      "      min_aperture_m: 0.0",
      "      max_aperture_m: 0.07",
      "      max_force_n: 30.0",
    ].join("\n");

    const parsed = validateRobotConfigYaml(yaml3Dof);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const chain = buildKinematicChainFromRobotConfig(parsed.config);
    expect(chain).not.toBeNull();
    if (!chain) return;
    expect(chain.joints.map((j) => j.name)).toEqual([
      "base_yaw",
      "shoulder_pitch",
      "elbow_pitch",
    ]);
    expect(chain.gripper?.maxApertureM).toBe(0.07);

    // Pick-and-Place 7-step skill + intermediate via-point insertion
    const home = getDefaultJointPositions(chain);
    const steps = generatePickAndPlaceSequence(
      chain,
      home,
      {
        id: "block-1",
        name: "Calibration Block",
        shape: "cube",
        position: [0.16, 0.06, 0.18],
        sizeM: 0.04,
        massKg: 0.25,
        color: "#2563eb",
      },
      [-0.14, 0.08, 0.18],
    );
    expect(steps).toHaveLength(7);

    const via = buildIntermediateViaStep(chain, steps[3]!, steps[4]!, 0.05);
    const withVia = [...steps.slice(0, 4), via, ...steps.slice(4)];
    const plan = planTaskSequence(chain, withVia, { profile: "s_curve", maxSpeed: 0.65 });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    expect(plan.trajectory.points.some((p) => p.graspedObjectId === "block-1")).toBe(true);

    // Closed-loop control simulation across all 4 control laws
    for (const architecture of ["computed_torque", "pid_ff", "impedance", "mpc_preview"] as const) {
      const sim = simulateClosedLoopControl(
        chain,
        plan.trajectory,
        { ...DEFAULT_CONTROL_TUNING, architecture },
        0,
      );
      expect(sim.samples).toHaveLength(plan.trajectory.points.length);
      expect(sim.naturalFrequencyHz).toBeGreaterThan(0);
      expect(sim.dampingRatio).toBeGreaterThan(0);
      expect(sim.estimatedPhaseMarginDeg).toBeGreaterThan(0);
    }

    // Robotics-AI 50 Hz episode export contract
    const episode = buildPolicyEpisodeExport(chain, plan.trajectory, plan.report, {
      robotId: parsed.config.robot.id,
      taskInstruction: "Pick and place block",
      controller: "computed_torque",
    });
    expect(episode.schema).toBe("hiyelx.robotics_ai.episode.v1");
    expect(episode.control_hz).toBe(50);
    expect(episode.frames).toHaveLength(plan.trajectory.points.length);

    // Bidirectional RRT-Connect automatically detours around a blocking workspace obstacle.
    const arm4 = getPresetKinematicChain("4-dof-arm");
    const qStart = [0.35, 1.1, 1.0, 1.0];
    const qGoal = [2.65, 1.1, 1.0, 1.0];
    const midFk = solveFk(arm4, {
      base_yaw: 1.5,
      shoulder_pitch: 1.1,
      elbow_pitch: 1.0,
      wrist_pitch: 1.0,
    });
    const obstacle = {
      id: "obs-mid",
      name: "Mid Pillar",
      position: [midFk.x, midFk.y, midFk.z] as const,
      radiusM: 0.07,
    };
    const rrt = planCollisionFreeJointPath(arm4, qStart, qGoal, [obstacle], { seed: 42 });
    expect(rrt.ok).toBe(true);
    expect(rrt.usedRrt).toBe(true);
    expect(rrt.waypoints.length).toBeGreaterThanOrEqual(3);

    const rrtCode = generateMotionPythonCode(
      arm4,
      [
        { base_yaw: 0.35, shoulder_pitch: 1.1, elbow_pitch: 1.0, wrist_pitch: 1.0 },
        { base_yaw: 2.65, shoulder_pitch: 1.1, elbow_pitch: 1.0, wrist_pitch: 1.0 },
      ],
      "s_curve",
      0.7,
      "joint",
      DEFAULT_CONTROL_TUNING,
      [obstacle],
    );
    expect(rrtCode).toContain("WorkspaceObstacle");
    expect(rrtCode).toContain("plan_collision_free_path");
  });

  it("derives a HIYELX Robotics branded 6-DOF chain from OEM/community arm.* models and plans all 5 Sample Motion Routes", () => {
    const yamlAbb = [
      'schema_version: "2"',
      "backend: sim",
      "physics_engine: kinematic",
      "robot:",
      '  id: "apex-assembly-cell"',
      '  name: "Apex Assembly Cell"',
      "components:",
      '  - id: "abb_irb120_arm"',
      '    category: "actuator"',
      '    model: "arm.abb.irb120"',
      "    settings:",
      '      arm-model: "irb120"',
      "      simulate-time: true",
      "      speed: 2.25",
      '  - id: "wrist_gripper"',
      '    category: "actuator"',
      '    model: "sim.gripper"',
      '    depends_on: ["abb_irb120_arm"]',
      "    settings:",
      "      min_aperture_m: 0.0",
      "      max_aperture_m: 0.085",
      "      max_force_n: 42.0",
    ].join("\n");

    const parsed = validateRobotConfigYaml(yamlAbb);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const chain = buildKinematicChainFromRobotConfig(parsed.config);
    expect(chain).not.toBeNull();
    if (!chain) return;
    // Simulation branding MUST stay strictly HIYELX Robotics (no ABB/IRB120 vendor leak)
    expect(chain.label).toContain("HIYELX Robotics");
    expect(chain.label).toContain("6-DOF Active YAML");
    expect(chain.label).not.toMatch(/ABB|IRB120|KUKA|FANUC/i);
    expect(chain.joints).toHaveLength(6);
    expect(chain.gripper?.maxApertureM).toBe(0.085);
    expect(chain.gripper?.maxForceN).toBe(42.0);

    // Every Sample Motion Route generates deterministic steps and plans at 50 Hz
    expect(SAMPLE_MOTION_ROUTES).toHaveLength(5);
    for (const route of SAMPLE_MOTION_ROUTES) {
      const steps = generateSampleMotionRoute(chain, route.id);
      expect(steps.length).toBeGreaterThanOrEqual(4);
      const outcome = planTaskSequence(chain, steps, {
        profile: route.recommendedProfile,
        defaultSpace: route.recommendedSpace,
        maxSpeed: 0.65,
      });
      expect(outcome.ok).toBe(true);
      if (outcome.ok) {
        expect(outcome.trajectory.sampleRateHz).toBe(50);
        expect(outcome.trajectory.points.length).toBeGreaterThan(10);
      }
    }
  });

  it("provides non-singular industrial ready poses, terminal tool0 wrist leverage, and SE(3) forward frames", () => {
    for (const template of ["4-dof-arm", "6-dof-arm"] as const) {
      const chain = getPresetKinematicChain(template);
      const ready = getDefaultJointPositions(chain);
      const diag = analyzePose(chain, ready);

      // Ready pose must never sit at a dead-vertical kinematic singularity or self-collision.
      expect(diag.manipulability).toBeGreaterThan(0.001);
      expect(diag.conditionNumber).toBeLessThan(25);
      expect(diag.clearance.colliding).toBe(false);

      // Forward frames include base_link, every revolute joint, and terminal tool0 flange.
      const frames = computeForwardKinematicsFrames(chain, ready);
      expect(frames).toHaveLength(chain.joints.length + 2);
      expect(frames[0]?.name).toBe("base_link");
      expect(frames[frames.length - 1]?.name).toBe("tool0");
      for (const frame of frames) {
        // Every frame rotation matrix must be orthonormal (column norms == 1).
        for (let col = 0; col < 3; col++) {
          const norm = Math.hypot(
            frame.rotation[0]![col]!,
            frame.rotation[1]![col]!,
            frame.rotation[2]![col]!,
          );
          expect(norm).toBeCloseTo(1, 5);
        }
      }
    }

    // Rotating 4-DOF wrist_pitch genuinely moves tool0 TCP thanks to toolOffsetXyz.
    const arm4 = getPresetKinematicChain("4-dof-arm");
    const ready4 = getDefaultJointPositions(arm4);
    const fk4A = solveFk(arm4, ready4);
    const fk4B = solveFk(arm4, { ...ready4, wrist_pitch: ready4.wrist_pitch! + 0.7 });
    const dist4 = Math.hypot(fk4A.x - fk4B.x, fk4A.y - fk4B.y, fk4A.z - fk4B.z);
    expect(dist4).toBeGreaterThan(0.03);

    // 6-DOF arm uses industrial Z-Y-Y-Z-Y-Z axes: joint_5 moves tool0 TCP, joint_4 & joint_6 rotate tool0 orientation.
    const arm6 = getPresetKinematicChain("6-dof-arm");
    expect(arm6.joints.map((j) => j.axisXyz)).toEqual([
      [0, 0, 1],
      [0, 1, 0],
      [0, 1, 0],
      [0, 0, 1],
      [0, 1, 0],
      [0, 0, 1],
    ]);
    const ready6 = getDefaultJointPositions(arm6);
    const fk6A = solveFk(arm6, ready6);
    const fk6Pitch = solveFk(arm6, { ...ready6, joint_5: ready6.joint_5! + 0.7 });
    expect(
      Math.hypot(fk6A.x - fk6Pitch.x, fk6A.y - fk6Pitch.y, fk6A.z - fk6Pitch.z),
    ).toBeGreaterThan(0.04);

    // Coaxial joint_6 roll keeps tool0 position invariant while rotating tool0 X-axis by ~90°.
    const framesBefore = computeForwardKinematicsFrames(arm6, ready6);
    const framesRolled = computeForwardKinematicsFrames(arm6, {
      ...ready6,
      joint_6: ready6.joint_6! + Math.PI / 2,
    });
    const toolBefore = framesBefore[framesBefore.length - 1]!;
    const toolRolled = framesRolled[framesRolled.length - 1]!;
    expect(
      Math.hypot(
        toolBefore.position[0] - toolRolled.position[0],
        toolBefore.position[1] - toolRolled.position[1],
        toolBefore.position[2] - toolRolled.position[2],
      ),
    ).toBeLessThan(1e-6);
    const xDot =
      toolBefore.rotation[0]![0]! * toolRolled.rotation[0]![0]! +
      toolBefore.rotation[1]![0]! * toolRolled.rotation[1]![0]! +
      toolBefore.rotation[2]![0]! * toolRolled.rotation[2]![0]!;
    expect(Math.abs(xDot)).toBeLessThan(1e-5);
  });

  it("solves 6-DOF SE(3) position + RPY orientation IK, Tool-Z relative approach, and limit-safe Named Poses", () => {
    const arm6 = getPresetKinematicChain("6-dof-arm");
    const targetQ = {
      joint_1: 0.45,
      joint_2: 0.55,
      joint_3: 1.1,
      joint_4: 0.35,
      joint_5: 0.85,
      joint_6: -0.4,
    };
    const desiredPose = solveFk(arm6, targetQ);
    const ik = solveIk(arm6, desiredPose, getDefaultJointPositions(arm6), {
      avoidCollision: true,
    });
    expect(ik.converged).toBe(true);
    expect(ik.positionErrorM).toBeLessThan(0.002);
    expect(ik.orientationErrorRad).toBeLessThan(0.035);

    // Tool-Z relative approach moves exactly 60 mm along rotated TCP Z-axis while preserving RPY.
    const approach = computeToolRelativeTarget(arm6, targetQ, [0, 0, -0.06]);
    const dist = Math.hypot(
      approach.x - desiredPose.x,
      approach.y - desiredPose.y,
      approach.z - desiredPose.z,
    );
    expect(Math.abs(dist - 0.06)).toBeLessThan(1e-6);
    expect(Math.abs(approach.roll - desiredPose.roll)).toBeLessThan(1e-6);
    expect(Math.abs(approach.pitch - desiredPose.pitch)).toBeLessThan(1e-6);
    expect(Math.abs(approach.yaw - desiredPose.yaw)).toBeLessThan(1e-6);

    // Named poses stay strictly inside every joint limit.
    const presets = getNamedPosePresets(arm6);
    expect(presets.map((p) => p.id)).toEqual(["home", "ready", "overhead", "inspect"]);
    for (const preset of presets) {
      for (const spec of arm6.joints) {
        const v = preset.joints[spec.name]!;
        expect(v).toBeGreaterThanOrEqual(spec.limit.lowerRad - 1e-6);
        expect(v).toBeLessThanOrEqual(spec.limit.upperRad + 1e-6);
      }
    }
  });

  it("extracts multi-limb groups only for bimanual robots and detects cross-branch collisions", () => {
    // 1. Single-arm robot returns NO multi-limb groups (keeps single-arm Studio UI uncluttered)
    const singleArmYaml = [
      'schema_version: "2"',
      "backend: sim",
      "robot:",
      "  id: so101-single",
      "  name: SO-101 Single Arm",
      "components:",
      "  - id: shoulder_pan",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -150, max_angle_deg: 150 }",
      "  - id: shoulder_lift",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -120, max_angle_deg: 120 }",
      "  - id: elbow_flex",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -135, max_angle_deg: 135 }",
    ].join("\n");
    const parsedSingle = validateRobotConfigYaml(singleArmYaml);
    expect(parsedSingle.ok).toBe(true);
    if (!parsedSingle.ok) return;
    expect(extractKinematicGroupsFromRobotConfig(parsedSingle.config)).toEqual([]);

    // 2. Bimanual robot cleanly partitions into Left Arm & Right Arm on shared torso_link
    const bimanualYaml = [
      'schema_version: "2"',
      "backend: sim",
      "robot:",
      "  id: bimanual-dual",
      "  name: Dual Arm Bench",
      "  design_ref: community/hiyelx/bimanual-starter@1.0.0",
      "components:",
      "  - id: left_shoulder_roll",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -90, max_angle_deg: 90 }",
      "  - id: left_shoulder_pitch",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -95, max_angle_deg: 95 }",
      "  - id: left_elbow_flex",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -100, max_angle_deg: 100 }",
      "  - id: right_shoulder_roll",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -90, max_angle_deg: 90 }",
      "  - id: right_shoulder_pitch",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -95, max_angle_deg: 95 }",
      "  - id: right_elbow_flex",
      "    category: actuator",
      "    model: sim.servo",
      "    settings: { min_angle_deg: -100, max_angle_deg: 100 }",
    ].join("\n");
    const parsedBi = validateRobotConfigYaml(bimanualYaml);
    expect(parsedBi.ok).toBe(true);
    if (!parsedBi.ok) return;

    const groups = extractKinematicGroupsFromRobotConfig(parsedBi.config);
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.groupId)).toEqual(["arm_left", "arm_right"]);
    expect(groups.map((g) => g.label)).toEqual(["Left Arm", "Right Arm"]);
    expect(groups[0]!.chain.baseLink).toBe("torso_link");
    expect(groups[1]!.chain.baseLink).toBe("torso_link");

    // Upright poses are cleanly separated (> 200 mm)
    const clearReport = computeCrossBranchClearance([
      {
        groupId: groups[0]!.groupId,
        label: groups[0]!.label,
        chain: groups[0]!.chain,
        joints: getDefaultJointPositions(groups[0]!.chain),
      },
      {
        groupId: groups[1]!.groupId,
        label: groups[1]!.label,
        chain: groups[1]!.chain,
        joints: getDefaultJointPositions(groups[1]!.chain),
      },
    ]);
    expect(clearReport.colliding).toBe(false);
    expect(clearReport.minClearanceMm).toBeGreaterThan(200);

    // Reaching both arms inward across y=0 triggers cross-arm self-collision
    const hitReport = computeCrossBranchClearance([
      {
        groupId: groups[0]!.groupId,
        label: groups[0]!.label,
        chain: groups[0]!.chain,
        joints: { left_shoulder_roll: 0.95, left_shoulder_pitch: 0, left_elbow_flex: 0 },
      },
      {
        groupId: groups[1]!.groupId,
        label: groups[1]!.label,
        chain: groups[1]!.chain,
        joints: { right_shoulder_roll: -0.95, right_shoulder_pitch: 0, right_elbow_flex: 0 },
      },
    ]);
    expect(hitReport.colliding).toBe(true);
    expect(hitReport.closestPair).not.toBeNull();
  });
});
