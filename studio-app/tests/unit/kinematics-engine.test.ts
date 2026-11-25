import { describe, expect, it } from "vitest";
import {
  analyzePose,
  generateMotionPythonCode,
  getDefaultJointPositions,
  getPresetKinematicChain,
  planTrajectory,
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
});
