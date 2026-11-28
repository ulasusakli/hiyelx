import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ProjectPathError,
  STARTER_TEMPLATES,
  UnsupportedProjectSchemaError,
  V1_ROBOT_TEMPLATES,
  assertSafeRelativePath,
  createStarterProjectSnapshot,
  createV1ProjectSnapshot,
  parseProjectManifestYaml,
  serializeProjectManifestYaml,
} from "@hiyelx/project-engine";
import {
  computeAutoLayout,
  parseRobotGraphYaml,
  projectDependsOn,
  reconcileGraphFromComponents,
  validateDependencyDag,
} from "@hiyelx/graph-engine";
import {
  computeLineDiff,
  patchRobotConfigYamlRoundTrip,
  validateRobotConfigYaml,
} from "@hiyelx/config-engine";

describe("P4.2 shared engine packages", () => {
  it.each(STARTER_TEMPLATES)("creates valid project + RobotConfig v2 + graph for %s", (template) => {
    const bundle = createStarterProjectSnapshot(template, `id-${template}`, `Name ${template}`);
    const roundTripped = parseProjectManifestYaml(serializeProjectManifestYaml(bundle.manifest));
    expect(roundTripped).toEqual(bundle.manifest);

    const validatedConfig = validateRobotConfigYaml(bundle.robotYaml);
    expect(validatedConfig.ok).toBe(true);

    const graph = parseRobotGraphYaml(bundle.graphYaml);
    const dag = validateDependencyDag(graph);
    expect(dag.ok).toBe(true);
  });

  it("enforces workspace path confinement and fail-closed project schema checks", () => {
    expect(assertSafeRelativePath("robot/robot.yaml")).toBe("robot/robot.yaml");
    for (const bad of ["", "  ", "/etc/passwd", "../escape.yaml", "robot/../../x.yaml", "a\\b.yaml"]) {
      expect(() => assertSafeRelativePath(bad)).toThrow(ProjectPathError);
    }

    expect(() =>
      parseProjectManifestYaml('schema_version: "99"\nproject:\n  id: a\n  name: A\n'),
    ).toThrow(UnsupportedProjectSchemaError);
  });

  it("allows closed-loop feedback cycles while rejecting cyclic dependency edges", async () => {
    const bundle = createStarterProjectSnapshot("canonical-mock-rover", "rover-1", "Rover 1");
    const graph = parseRobotGraphYaml(bundle.graphYaml);
    const dag = validateDependencyDag(graph);
    expect(dag.ok).toBe(true);
    expect(projectDependsOn(graph)).toEqual({
      base_imu: ["drive_motor"],
      drive_motor: ["wheel_encoder"],
      front_camera: ["base_imu"],
      wheel_encoder: [],
    });

    const layout = await computeAutoLayout(graph);
    expect(Object.keys(layout).sort()).toEqual(graph.nodes.map((n) => n.id).sort());

    const cyclic = validateDependencyDag({
      schema_version: "1",
      nodes: [
        { id: "a", kind: "sensor", label: "A" },
        { id: "b", kind: "actuator", label: "B" },
      ],
      edges: [
        { id: "d1", source: "a", target: "b", kind: "dependency" },
        { id: "d2", source: "b", target: "a", kind: "dependency" },
      ],
    });
    expect(cyclic.ok).toBe(false);
    if (!cyclic.ok) {
      expect(cyclic.cycle).toEqual(["a", "b", "a"]);
    }
  });

  it("preserves YAML header comments on round-trip edits and computes clean line diffs", () => {
    const bundle = createStarterProjectSnapshot("canonical-mock-rover", "rover-1", "Rover 1");
    const parsed = validateRobotConfigYaml(bundle.robotYaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const updatedYaml = patchRobotConfigYamlRoundTrip(bundle.robotYaml, {
      ...parsed.config,
      runtime: { ...parsed.config.runtime, tick_rate_hz: 100.0 },
    });
    expect(updatedYaml).toContain("# HIYELX Canonical Simulation Rover");
    const revalidated = validateRobotConfigYaml(updatedYaml);
    expect(revalidated.ok).toBe(true);
    if (revalidated.ok) {
      expect(revalidated.config.runtime.tick_rate_hz).toBe(100.0);
    }

    const diff = computeLineDiff(bundle.robotYaml, updatedYaml);
    expect(diff.some((line) => line.kind === "remove" && line.text.includes("50"))).toBe(true);
    expect(diff.some((line) => line.kind === "add" && line.text.includes("100"))).toBe(true);
  });

  it("fails closed on invalid YAML syntax, extra fields, or circular depends_on in robot.yaml", () => {
    const badSyntax = validateRobotConfigYaml("schema_version: [unterminated");
    expect(badSyntax.ok).toBe(false);

    const badVersion = validateRobotConfigYaml('schema_version: "1"\nrobot:\n  id: a\n  name: A\ncomponents: []\n');
    expect(badVersion.ok).toBe(false);

    const cyclicRobot = validateRobotConfigYaml([
      'schema_version: "2"',
      "robot:",
      '  id: "r1"',
      '  name: "R1"',
      "components:",
      '  - id: "m1"',
      '    category: "actuator"',
      '    model: "mock.motor"',
      '    depends_on: ["m2"]',
      '  - id: "m2"',
      '    category: "feedback"',
      '    model: "mock.encoder"',
      '    depends_on: ["m1"]',
    ].join("\n"));
    expect(cyclicRobot.ok).toBe(false);
    if (!cyclicRobot.ok) {
      expect(cyclicRobot.diagnostics.some((d) => d.message.includes("cycle"))).toBe(true);
    }
  });

  it("maintains strict contract parity with Python canonical examples/configs/mock-robot.yaml", () => {
    const testDir = path.dirname(fileURLToPath(import.meta.url));
    const canonicalPath = path.resolve(testDir, "../../../examples/configs/mock-robot.yaml");
    const yamlText = fs.readFileSync(canonicalPath, "utf8");
    const validated = validateRobotConfigYaml(yamlText);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.config.schema_version).toBe("2");
      expect(validated.config.robot.id).toBe("hiyelx-mock-rover-01");
      expect(validated.config.components.map((c) => c.id)).toEqual([
        "wheel_encoder",
        "drive_motor",
        "base_imu",
        "front_camera",
      ]);
    }
  });

  it.each(V1_ROBOT_TEMPLATES)(
    "creates valid v1.0 simulation-first snapshot for %s with sim presets and acyclic DAG",
    (template) => {
      const bundle = createV1ProjectSnapshot({
        template,
        projectId: `v1-${template}`,
        projectName: `V1 ${template}`,
        physicsEngine: "mujoco",
      });
      const validated = validateRobotConfigYaml(bundle.robotYaml);
      expect(validated.ok).toBe(true);
      if (validated.ok) {
        expect(validated.config.backend).toBe("sim");
        expect(validated.config.physics_engine).toBe("mujoco");
      }
      const graph = parseRobotGraphYaml(bundle.graphYaml);
      const dag = validateDependencyDag(graph);
      expect(dag.ok).toBe(true);
    },
  );

  it("rejects out-of-bounds simulation preset limits before saving", () => {
    const badServoLimits = validateRobotConfigYaml(
      [
        'schema_version: "2"',
        "backend: sim",
        "robot:",
        '  id: "bad-arm"',
        '  name: "Bad Arm"',
        "components:",
        '  - id: "joint_1"',
        '    category: "actuator"',
        '    model: "sim.servo"',
        "    settings:",
        "      min_angle_deg: 180",
        "      max_angle_deg: 90",
        "      max_torque_nm: -1",
      ].join("\n"),
    );
    expect(badServoLimits.ok).toBe(false);
    if (!badServoLimits.ok) {
      expect(badServoLimits.diagnostics.some((d) => d.message.includes("min_angle_deg"))).toBe(true);
      expect(badServoLimits.diagnostics.some((d) => d.message.includes("max_torque_nm"))).toBe(true);
    }
  });

  it("reconciles visual graph and depends_on edges live from robot.yaml while preserving controllers and flow channels", () => {
    const bundle = createStarterProjectSnapshot("canonical-mock-rover", "rover-1", "Rover 1");
    const initialGraph = parseRobotGraphYaml(bundle.graphYaml);
    const parsed = validateRobotConfigYaml(bundle.robotYaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // Simulate direct YAML edit: remove front_camera, add arm_lidar depending on base_imu.
    const nextComponents = [
      ...parsed.config.components.filter((c) => c.id !== "front_camera"),
      {
        id: "arm_lidar",
        category: "spatial" as const,
        model: "sim.range_sensor",
        depends_on: ["base_imu"],
        settings: { min_range_m: 0.05, max_range_m: 6.0, fov_deg: 20.0 },
      },
    ];

    const reconciled = reconcileGraphFromComponents(
      initialGraph,
      bundle.layout.positions,
      nextComponents,
    );

    const nodeIds = reconciled.graph.nodes.map((n) => n.id);
    expect(nodeIds).toContain("arm_lidar");
    expect(nodeIds).toContain("motion_controller");
    expect(nodeIds).not.toContain("front_camera");

    // Verify new YAML depends_on became a dependency edge & closed-loop feedback edge survived.
    expect(
      reconciled.graph.edges.some(
        (e) => e.kind === "dependency" && e.source === "base_imu" && e.target === "arm_lidar",
      ),
    ).toBe(true);
    expect(
      reconciled.graph.edges.some(
        (e) => e.kind === "feedback" && e.source === "drive_motor" && e.target === "motion_controller",
      ),
    ).toBe(true);
    expect(reconciled.positions["arm_lidar"]).toBeDefined();
  });

  it("validates and round-trip patches schema_version 3 multi-part hiyelx.yaml directly in Studio", () => {
    const v3Yaml = [
      "# Multi-Part HIYELX Machine",
      'schema_version: "3"',
      "backend: sim",
      "physics_engine: mujoco",
      "topology:",
      "  workspace: hiyelx-robotics",
      "  location_path:",
      "    - assembly-robotics-team",
      "  machine_id: apex-cell-04",
      '  machine_name: "Apex 6-DOF Assembly Cell #04"',
      "parts:",
      "  - id: main-controller",
      "    role: main",
      "    host: nuc-cell-04.local",
      "    runtime:",
      "      tick_rate_hz: 50.0",
      "      heartbeat_timeout_ms: 500",
      "      log_level: INFO",
      "      history_retention_days: 14",
      "    components:",
      "      - id: cell_imu",
      "        category: spatial",
      "        model: sim.imu",
      "        depends_on: []",
      "        settings:",
      "          sample_rate_hz: 100.0",
      "      - id: ur5e_arm",
      "        category: actuator",
      "        model: arm.hiyelx.ur5e",
      "        depends_on:",
      "          - cell_imu",
      "        settings:",
      "          arm-model: ur5e",
      "          simulate-time: true",
      "          speed: 1.5",
      "  - id: vision-edge-rpi",
      "    role: sub_part",
      "    parent_part: main-controller",
      "    host: rpi-wrist-04.local",
      "    components: []",
      "",
    ].join("\n");

    const parsed = validateRobotConfigYaml(v3Yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.config.robot.name).toBe("Apex 6-DOF Assembly Cell #04");
    expect(parsed.config.components.map((c) => c.id)).toEqual(["cell_imu", "ur5e_arm"]);

    const patched = patchRobotConfigYamlRoundTrip(v3Yaml, {
      ...parsed.config,
      components: parsed.config.components.map((c) =>
        c.id === "ur5e_arm" ? { ...c, settings: { ...c.settings, speed: 2.0 } } : c,
      ),
    });
    expect(patched).toContain("# Multi-Part HIYELX Machine");
    expect(patched).toContain('schema_version: "3"');
    expect(patched).toContain("role: sub_part");
    expect(patched).toContain("speed: 2");
    expect(validateRobotConfigYaml(patched).ok).toBe(true);
  });
});
