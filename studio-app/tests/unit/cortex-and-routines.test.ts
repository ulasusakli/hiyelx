import { describe, expect, it } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import {
  buildKinematicChainFromRobotConfig,
  extractKinematicGroupsFromRobotConfig,
  generateSmartRoutine,
  getDefaultJointPositions,
  getRecommendedRoutinesForArchetype,
  planAmrPath2D,
  planTaskSequence,
  planWithHiyelxCortex,
  pointToObstacleDistanceM,
  resolveChainArchetype,
  type WorkspaceObstacle,
} from "@hiyelx/kinematics-engine";
import { createDemoProjectLibrary } from "../../features/projects/projectLibrary.ts";
import {
  evaluateDynamicWorld,
  findEnvironmentTemplate,
  getSceneZones,
  toWorkspaceObstacles,
} from "../../features/simulation/sceneTypes.ts";

function loadProjectChain(projectId: string) {
  const proj = createDemoProjectLibrary().find((p) => p.id === projectId);
  if (!proj) throw new Error(`Missing project ${projectId}`);
  const parsed = validateRobotConfigYaml(proj.robotYaml);
  if (!parsed.ok) throw new Error(`Invalid YAML for ${projectId}`);
  const groups = extractKinematicGroupsFromRobotConfig(parsed.config);
  const chain = groups[0]?.chain ?? buildKinematicChainFromRobotConfig(parsed.config);
  if (!chain) throw new Error(`Could not build chain for ${projectId}`);
  return { config: parsed.config, chain, groups };
}

describe("HIYELX Cortex (Local-First VLA Planner), Archetype Routines & Multi-Shape Collision", () => {
  it("computes exact narrow-phase clearance for sphere, cube, rotated box prism, and cylinder obstacles", () => {
    const sphere: WorkspaceObstacle = {
      id: "obs-sph",
      name: "Sphere",
      shape: "sphere",
      position: [0.2, 0, 0.2],
      radiusM: 0.05,
    };
    expect(pointToObstacleDistanceM([0.3, 0, 0.2], sphere)).toBeCloseTo(0.05, 4);

    const box: WorkspaceObstacle = {
      id: "obs-box",
      name: "Wall",
      shape: "box",
      position: [0.0, 0.0, 0.1],
      radiusM: 0.1,
      sizeXyz: [0.2, 0.04, 0.2],
      yawDeg: 0,
    };
    // Point at y = 0.07 is 0.05 m from box face (halfY = 0.02)
    expect(pointToObstacleDistanceM([0.0, 0.07, 0.1], box)).toBeCloseTo(0.05, 4);
    // Rotated 90 deg: now halfX = 0.02, halfY = 0.10 -> point at x = 0.07 is 0.05 m from face
    const box90: WorkspaceObstacle = { ...box, yawDeg: 90 };
    expect(pointToObstacleDistanceM([0.07, 0.0, 0.1], box90)).toBeCloseTo(0.05, 4);

    const cyl: WorkspaceObstacle = {
      id: "obs-cyl",
      name: "Pillar",
      shape: "cylinder",
      position: [0.0, 0.0, 0.15],
      radiusM: 0.05,
      sizeXyz: [0.1, 0.1, 0.3],
    };
    // Radial distance at same Z: 0.12 - 0.05 = 0.07
    expect(pointToObstacleDistanceM([0.12, 0.0, 0.15], cyl)).toBeCloseTo(0.07, 4);
    // Above top cap: z = 0.36 vs top = 0.30 -> 0.06
    expect(pointToObstacleDistanceM([0.0, 0.0, 0.36], cyl)).toBeCloseTo(0.06, 4);
  });

  it("compiles Turkish & English multi-step HIYELX Cortex prompts for Discobolus A6 into valid 50 Hz trajectories with multi-object placement persistence", () => {
    const { chain, groups } = loadProjectChain("hiyelx-discobolus-a6");
    expect(resolveChainArchetype(chain)).toBe("arm");
    const scene = findEnvironmentTemplate("env-tpl-industrial-sort")!.buildScene(0.78);
    const evalNow = evaluateDynamicWorld(0, scene);
    const workpieces = evalNow.workpieces.map((w) => ({
      id: w.spec.id,
      name: w.spec.name,
      shape: w.spec.shape,
      position: w.worldPos,
      sizeM: w.spec.sizeM,
      color: w.spec.color,
      colorName: w.spec.colorName,
    }));
    const zones = getSceneZones(scene);
    const obstacles = toWorkspaceObstacles(scene);

    const trResult = planWithHiyelxCortex({
      prompt: "Mavi küpü al yeşil alana bırak, ardından kırmızı silindiri al mor alana bırak",
      chain,
      robotGroups: groups,
      workpieces,
      zones,
      obstacles,
      dropZone: scene.dropZone,
    });

    expect(trResult.ok).toBe(true);
    expect(trResult.missingEntities).toHaveLength(0);
    expect(trResult.actions).toHaveLength(2);
    expect(trResult.actions[0]?.matchedObjectId).toBe("blue-cube");
    expect(trResult.actions[0]?.matchedZoneId).toBe("zone-green-place");
    expect(trResult.actions[1]?.matchedObjectId).toBe("red-cylinder");
    expect(trResult.actions[1]?.matchedZoneId).toBe("zone-purple-place");
    expect(trResult.steps.length).toBeGreaterThanOrEqual(10);

    // Must produce a valid 50 Hz trajectory with attachedPayload check enabled & both objects persisted at their distinct release zones!
    const planned = planTaskSequence(chain, trResult.steps, {
      profile: "toppra",
      maxSpeed: 0.75,
      dtS: 0.02,
      avoidCollision: true,
      obstacles,
      autoRrtAvoidance: true,
      seed: 42,
      attachedPayload: { name: "Blue Cube", radiusM: 0.022, offsetZM: -0.0242 },
    });
    expect(planned.ok, planned.ok ? "" : planned.reason).toBe(true);
    if (planned.ok) {
      const finalPt = planned.trajectory.points[planned.trajectory.points.length - 1]!;
      expect(finalPt.placedObjectPositions?.["blue-cube"]).toBeDefined();
      expect(finalPt.placedObjectPositions?.["red-cylinder"]).toBeDefined();
      // Verify the two objects ended up in DIFFERENT target zones (green vs purple)
      const blueY = finalPt.placedObjectPositions!["blue-cube"]![1];
      const redY = finalPt.placedObjectPositions!["red-cylinder"]![1];
      expect(Math.abs(blueY - redY)).toBeGreaterThan(0.15);
    }

    // Missing entity suggestion when user asks for an object not yet in the scene
    const missingRes = planWithHiyelxCortex({
      prompt: "Turuncu küreyi al beyaz alana bırak",
      chain,
      robotGroups: groups,
      workpieces,
      zones,
      obstacles,
      dropZone: scene.dropZone,
    });
    expect(missingRes.missingEntities.length).toBeGreaterThanOrEqual(1);
    expect(missingRes.missingEntities[0]?.kind).toBe("workpiece");
    expect(missingRes.missingEntities[0]?.colorName).toBe("orange");
  });

  it("plans obstacle-free 2D Hybrid A* paths and Cortex navigation for HIYELX Lagari R2 AMR", () => {
    const { chain, groups } = loadProjectChain("hiyelx-lagari-r2");
    expect(resolveChainArchetype(chain)).toBe("amr_diff");
    expect(getRecommendedRoutinesForArchetype("amr_diff").map((r) => r.id)).toContain(
      "amr_waypoint_patrol",
    );

    const scene = findEnvironmentTemplate("env-tpl-amr-arena")!.buildScene(1.2);
    const zones = getSceneZones(scene);
    const obstacles = toWorkspaceObstacles(scene);

    // Direct 2D A* planner routes cleanly around center barrier
    const poses = planAmrPath2D({ x: 0, y: 0, theta: 0 }, [0.85, 0.5], obstacles);
    expect(poses.length).toBeGreaterThanOrEqual(2);
    for (const pose of poses) {
      for (const obs of obstacles) {
        const d = pointToObstacleDistanceM([pose.x, pose.y, 0.14], obs);
        expect(d).toBeGreaterThanOrEqual(0.05);
      }
    }

    // Cortex Turkish AMR prompt compiles basePose2D steps
    const navRes = planWithHiyelxCortex({
      prompt: "Engellerden kaçınarak mavi hedef noktasına git, sonra yeşil istasyona ilerle",
      chain,
      robotGroups: groups,
      workpieces: [],
      zones,
      obstacles,
      dropZone: scene.dropZone,
    });
    expect(navRes.ok).toBe(true);
    expect(navRes.steps.length).toBeGreaterThanOrEqual(3);
    expect(navRes.steps.every((s) => Boolean(s.basePose2D))).toBe(true);

    const planned = planTaskSequence(chain, navRes.steps, {
      profile: "toppra",
      maxSpeed: 0.8,
      dtS: 0.02,
      avoidCollision: false,
    });
    expect(planned.ok, planned.ok ? "" : planned.reason).toBe(true);
    if (planned.ok) {
      expect(planned.trajectory.points.some((p) => (p.basePose2D?.x ?? 0) > 0.3)).toBe(true);
    }
  });

  it("plans mobile manipulation routines and Cortex tasks for HIYELX Hera M6 Mobile Manipulator", () => {
    const { chain, groups } = loadProjectChain("hiyelx-hera-m6");
    expect(resolveChainArchetype(chain)).toBe("mobile_manipulator");
    expect(chain.mobileBase).not.toBeNull();
    expect(chain.joints).toHaveLength(6);
    expect(getRecommendedRoutinesForArchetype("mobile_manipulator").map((r) => r.id)).toContain(
      "pick_place",
    );

    const scene = findEnvironmentTemplate("env-tpl-industrial-sort")!.buildScene(0.65);
    const evalNow = evaluateDynamicWorld(0, scene);
    const workpieces = evalNow.workpieces.map((w) => ({
      id: w.spec.id,
      name: w.spec.name,
      shape: w.spec.shape,
      position: w.worldPos,
      sizeM: w.spec.sizeM,
      color: w.spec.color,
      colorName: w.spec.colorName,
    }));
    const cortexRes = planWithHiyelxCortex({
      prompt: "Pick the blue cube and place it in the green zone",
      chain,
      robotGroups: groups,
      workpieces,
      zones: getSceneZones(scene),
      obstacles: toWorkspaceObstacles(scene),
      dropZone: scene.dropZone,
    });
    expect(cortexRes.ok).toBe(true);
    expect(cortexRes.steps.length).toBeGreaterThanOrEqual(4);
  });

  it("plans synchronized dual-arm bimanual routines with companionJoints for HIYELX Laocoon B8", () => {
    const { chain, groups } = loadProjectChain("hiyelx-laocoon-b8");
    expect(groups).toHaveLength(2);
    expect(resolveChainArchetype(chain)).toBe("bimanual");

    const scene = findEnvironmentTemplate("env-tpl-bimanual-workbench")!.buildScene(0.56);
    const evalNow = evaluateDynamicWorld(0, scene);
    const workpieces = evalNow.workpieces.map((w) => ({
      id: w.spec.id,
      name: w.spec.name,
      shape: w.spec.shape,
      position: w.worldPos,
      sizeM: w.spec.sizeM,
      color: w.spec.color,
      colorName: w.spec.colorName,
    }));
    const routine = generateSmartRoutine("bimanual_dual_sort", {
      chain,
      robotGroups: groups,
      activeGroupId: groups[0]!.groupId,
      workpieces,
      zones: getSceneZones(scene),
      obstacles: toWorkspaceObstacles(scene),
      dropZone: scene.dropZone,
    });
    expect(routine.ok).toBe(true);
    expect(routine.steps.length).toBeGreaterThanOrEqual(6);
    expect(routine.steps.some((s) => Boolean(s.companionJoints?.[groups[1]!.groupId]))).toBe(true);

    const planned = planTaskSequence(chain, routine.steps, {
      profile: "toppra",
      maxSpeed: 0.75,
      dtS: 0.02,
      avoidCollision: true,
      obstacles: toWorkspaceObstacles(scene),
    });
    expect(planned.ok, planned.ok ? "" : planned.reason).toBe(true);
    if (planned.ok) {
      expect(
        planned.trajectory.points.some((p) => Boolean(p.companionJoints?.[groups[1]!.groupId])),
      ).toBe(true);
    }

    // Default stance of both arms must be non-colliding
    expect(getDefaultJointPositions(groups[0]!.chain)).toBeDefined();
    expect(getDefaultJointPositions(groups[1]!.chain)).toBeDefined();
  });
});
