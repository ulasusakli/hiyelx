import { describe, expect, it } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import {
  buildRobotPreviewFromYaml,
  parseUrdfDocument,
  STARTER_URDF_TEMPLATES,
} from "../../features/configuration/urdfPreview.ts";

describe("urdfPreview (live custom URDF & robot.yaml 3D parsing)", () => {
  it("parses all 3 starter URDF templates into valid visuals, joints, and schema-v2 robot.yaml", () => {
    expect(STARTER_URDF_TEMPLATES).toHaveLength(3);
    for (const starter of STARTER_URDF_TEMPLATES) {
      const parsed = parseUrdfDocument(starter.xml, {
        friendlyName: starter.name,
        workspaceSlug: "acme-lab",
        filename: `${starter.id}.urdf`,
      });
      expect(parsed.ok, starter.id).toBe(true);
      if (!parsed.ok) continue;
      expect(parsed.links.length).toBeGreaterThanOrEqual(3);
      expect(parsed.links.some((l) => l.visuals.length > 0)).toBe(true);
      expect(parsed.actuatedCount).toBeGreaterThanOrEqual(2);
      expect(parsed.design.ref).toMatch(/^workspace\/acme-lab\//);

      const yamlCheck = validateRobotConfigYaml(parsed.generatedRobotYaml);
      expect(yamlCheck.ok, starter.id).toBe(true);
    }
  });

  it("rejects empty XML, malformed XML, and documents missing <robot>", () => {
    expect(parseUrdfDocument("").ok).toBe(false);
    expect(parseUrdfDocument("<robot><link></robot>").ok).toBe(false);
    expect(parseUrdfDocument("<world><box/></world>").ok).toBe(false);
  });

  it("surfaces a helpful warning when external STL/GLB mesh references are present", () => {
    const xml = `<robot name="mesh_bot">
      <link name="base_link">
        <visual><geometry><mesh filename="meshes/base.glb" scale="1 1 1"/></geometry></visual>
      </link>
    </robot>`;
    const parsed = parseUrdfDocument(xml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.meshRefCount).toBe(1);
    expect(parsed.warnings.some((w) => w.includes(".zip"))).toBe(true);
  });

  it("resolves live 3D previews from valid robot.yaml and reports errors/empty states honestly", () => {
    const empty = buildRobotPreviewFromYaml(
      'schema_version: "2"\nbackend: sim\nrobot:\n  id: blank\n  name: Blank\ncomponents: []\n',
    );
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.isEmpty).toBe(true);

    const broken = buildRobotPreviewFromYaml('schema_version: "99"\nrobot:\n  id: x\n  name: X\ncomponents: []\n');
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.error).toBeTruthy();

    const custom = parseUrdfDocument(STARTER_URDF_TEMPLATES[0]!.xml);
    expect(custom.ok).toBe(true);
    if (!custom.ok) return;
    const preview = buildRobotPreviewFromYaml(custom.generatedRobotYaml, [custom.design]);
    expect(preview.ok).toBe(true);
    if (preview.ok) expect(preview.dofCount).toBe(3);
  });
});
