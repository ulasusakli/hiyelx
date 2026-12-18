import { describe, expect, it } from "vitest";
import {
  ENVIRONMENT_ASSISTED_RECIPES,
  HIYELX_ENVIRONMENT_TEMPLATES,
  createDefaultSharedScene,
  evaluateDynamicWorld,
  findEnvironmentTemplate,
  parseEnvironmentYaml,
  serializeEnvironmentYaml,
  type SharedSimulationScene,
} from "../../features/simulation/sceneTypes.ts";

describe("HIYELX 3D Simulation Dynamic World (Conveyors & Accelerated Workpieces)", () => {
  it("moves conveyor-bound workpieces at constant velocity and wraps smoothly on loop respawn", () => {
    const base = createDefaultSharedScene(0.55);
    const scene: SharedSimulationScene = {
      ...base,
      conveyors: [
        {
          ...base.conveyors[0]!,
          id: "conv-1",
          position: [0.25, 0.0, 0.14],
          lengthM: 1.0,
          yawDeg: 90, // +Y travel direction
          running: true,
          speedMps: 0.1,
          accelMps2: 0,
          maxSpeedMps: 0.5,
          loopRespawn: true,
        },
      ],
      workpieces: [
        {
          ...base.workpieces[0]!,
          id: "box-1",
          conveyorId: "conv-1",
          beltOffsetM: -0.2,
          sizeM: 0.04,
        },
      ],
    };

    const t0 = evaluateDynamicWorld(0, scene);
    expect(t0.workpieces[0]!.worldPos[1]).toBeCloseTo(-0.2, 4);
    expect(t0.workpieces[0]!.worldVel[1]).toBeCloseTo(0.1, 4);

    // At t = 2.0 s, displacement = +0.2 m => y = 0.0
    const t2 = evaluateDynamicWorld(2.0, scene);
    expect(t2.workpieces[0]!.worldPos[1]).toBeCloseTo(0.0, 4);

    // At t = 10.0 s, displacement = +1.0 m => wraps smoothly inside [-halfLen, +halfLen]
    const t10 = evaluateDynamicWorld(10.0, scene);
    expect(Math.abs(t10.workpieces[0]!.worldPos[1])).toBeLessThanOrEqual(0.461);
  });

  it("integrates linear conveyor acceleration and clamps smoothly at maxSpeedMps", () => {
    const base = createDefaultSharedScene(0.55);
    const scene: SharedSimulationScene = {
      ...base,
      conveyors: [
        {
          ...base.conveyors[0]!,
          id: "conv-acc",
          position: [0.0, 0.0, 0.14],
          lengthM: 2.0,
          yawDeg: 0, // +X travel direction
          running: true,
          speedMps: 0.1,
          accelMps2: 0.2,
          maxSpeedMps: 0.3, // saturates at t = 1.0 s
          loopRespawn: false,
        },
      ],
      workpieces: [
        {
          ...base.workpieces[0]!,
          id: "part-acc",
          conveyorId: "conv-acc",
          beltOffsetM: 0.0,
        },
      ],
    };

    // t = 0.5 s: v = 0.1 + 0.2*0.5 = 0.2 m/s, x = 0.1*0.5 + 0.5*0.2*0.25 = 0.075 m
    const tHalf = evaluateDynamicWorld(0.5, scene);
    expect(tHalf.conveyors[0]!.instantSpeedMps).toBeCloseTo(0.2, 4);
    expect(tHalf.workpieces[0]!.worldPos[0]).toBeCloseTo(0.075, 4);

    // t = 2.0 s: saturates at t=1s (x=0.2 m), then +0.3*1s => x = 0.5 m, v = 0.3 m/s
    const tTwo = evaluateDynamicWorld(2.0, scene);
    expect(tTwo.conveyors[0]!.instantSpeedMps).toBeCloseTo(0.3, 4);
    expect(tTwo.workpieces[0]!.worldPos[0]).toBeCloseTo(0.5, 4);
  });

  it("moves free workpieces with independent velocity + linear acceleration, and tracks grasped/placed states", () => {
    const base = createDefaultSharedScene(0.55);
    const scene: SharedSimulationScene = {
      ...base,
      workpieces: [
        {
          ...base.workpieces[0]!,
          id: "free-1",
          conveyorId: null,
          position: [0.0, 0.0, 0.04],
          velocity: [0.05, -0.02, 0],
          acceleration: [0.1, 0, 0],
          sizeM: 0.04,
        },
      ],
    };

    // t = 2.0 s: x = 0.05*2 + 0.5*0.1*4 = 0.30, y = -0.04, vx = 0.25
    const freeState = evaluateDynamicWorld(2.0, scene);
    expect(freeState.workpieces[0]!.worldPos[0]).toBeCloseTo(0.3, 4);
    expect(freeState.workpieces[0]!.worldPos[1]).toBeCloseTo(-0.04, 4);
    expect(freeState.workpieces[0]!.worldVel[0]).toBeCloseTo(0.25, 4);

    // When grasped by end-effector, follows EE world position cleanly
    const graspedState = evaluateDynamicWorld(2.0, scene, {
      graspedPartId: "free-1",
      eeWorld: [0.12, 0.08, 0.3],
    });
    expect(graspedState.workpieces[0]!.grasped).toBe(true);
    expect(graspedState.workpieces[0]!.worldPos[0]).toBeCloseTo(0.12, 4);
    expect(graspedState.workpieces[0]!.worldPos[1]).toBeCloseTo(0.08, 4);

    // When placed with explicit multi-object target positions, each object rests at its own zone
    const placedMulti = evaluateDynamicWorld(2.0, scene, {
      placedPartIds: new Set(["free-1"]),
      placedObjectPositions: { "free-1": [-0.22, 0.16, 0.04] },
    });
    expect(placedMulti.workpieces[0]!.placed).toBe(true);
    expect(placedMulti.workpieces[0]!.worldPos[0]).toBeCloseTo(-0.22, 4);
    expect(placedMulti.workpieces[0]!.worldPos[1]).toBeCloseTo(0.16, 4);
  });

  it("provides 10 robot-matched @hiyelx Verified v2 Environment Templates across all 5 flagship robots with fail-closed YAML round-trip", () => {
    expect(HIYELX_ENVIRONMENT_TEMPLATES).toHaveLength(10);
    const ids = new Set(HIYELX_ENVIRONMENT_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(HIYELX_ENVIRONMENT_TEMPLATES.length);
    for (const tpl of HIYELX_ENVIRONMENT_TEMPLATES) {
      expect(tpl.visibility).toBe("community");
      expect(tpl.publisher).toBe("hiyelx");
      expect(tpl.verified).toBe(true);
      expect(tpl.recommendedRobots?.length ?? 0).toBeGreaterThanOrEqual(1);
    }
    for (const robot of ["Discobolus A6", "Kouros S5", "Laocoon B8", "Lagari R2", "Hera M6"]) {
      const matching = HIYELX_ENVIRONMENT_TEMPLATES.filter((t) =>
        t.recommendedRobots?.includes(robot),
      );
      expect(matching.length).toBeGreaterThanOrEqual(2);
    }
    expect(JSON.stringify(ENVIRONMENT_ASSISTED_RECIPES)).not.toMatch(/Nike R2|Apollo G2/);
    expect(ENVIRONMENT_ASSISTED_RECIPES.length).toBeGreaterThanOrEqual(5);

    // Industrial Sort template (Discobolus A6 / Kouros S5) has colored workpieces + semantic zones + prism obstacle
    const sortTpl = findEnvironmentTemplate("env-tpl-industrial-sort");
    expect(sortTpl).not.toBeNull();
    const builtSort = sortTpl!.buildScene(0.6);
    expect(builtSort.zones?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(builtSort.workpieces.length).toBeGreaterThanOrEqual(3);
    expect(builtSort.obstacles.length).toBeGreaterThanOrEqual(1);

    // Legacy template alias resolves transparently
    const legacyObs = findEnvironmentTemplate("env-tpl-obstacle-course");
    expect(legacyObs).not.toBeNull();

    // AMR Arena template (Nike R2) has multi-shape obstacles (box + cylinder) and keep-out/waypoint zones
    const amrTpl = findEnvironmentTemplate("env-tpl-amr-arena");
    expect(amrTpl).not.toBeNull();
    const amrScene = amrTpl!.buildScene(1.2);
    expect(amrScene.obstacles.some((o) => o.shape === "box")).toBe(true);
    expect(amrScene.obstacles.some((o) => o.shape === "cylinder")).toBe(true);
    expect(amrScene.zones?.some((z) => z.kind === "keep_out")).toBe(true);
    expect(amrScene.zones?.some((z) => z.kind === "waypoint")).toBe(true);

    const yamlText = serializeEnvironmentYaml(builtSort);
    expect(yamlText).toContain("kind: hiyelx.working_environment");
    expect(yamlText).toContain('schema_version: "2"');
    expect(yamlText).toContain("zones:");

    const parsed = parseEnvironmentYaml(yamlText);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.scene.zones?.length).toBe(builtSort.zones?.length);
      expect(parsed.scene.obstacles).toHaveLength(builtSort.obstacles.length);
      expect(parsed.scene.workpieces).toHaveLength(builtSort.workpieces.length);
      expect(parsed.scene.dropZone[0]).toBeCloseTo(builtSort.dropZone[0], 3);
    }

    const badYaml = parseEnvironmentYaml("- not-a-mapping");
    expect(badYaml.ok).toBe(false);
  });
});
