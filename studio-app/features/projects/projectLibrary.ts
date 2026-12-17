import { stringify as stringifyYaml } from "yaml";
import {
  createStarterProjectSnapshot,
  createV1ProjectSnapshot,
  projectManifestSchema,
  type CanvasLayoutDocument,
  type ProjectManifest,
  type StarterTemplate,
  type V1PhysicsEngine,
  type V1RobotTemplate,
} from "@hiyelx/project-engine";
import { validateRobotConfigYaml, type PhysicsEngine } from "@hiyelx/config-engine";
import {
  findRobotTemplate,
  type RobotTemplateSpec,
} from "@hiyelx/workspace-engine";

export type ProjectCategory = "arm" | "mobile" | "other";

export interface StoredStudioProject {
  readonly id: string;
  readonly manifest: ProjectManifest;
  readonly robotYaml: string;
  readonly graphYaml: string;
  readonly layout: CanvasLayoutDocument;
  readonly updatedAt: string;
}

const STORAGE_KEY = "hiyelx.studio.projects.v4";

export function classifyProjectCategory(template: string | null | undefined): ProjectCategory {
  if (
    template === "6-dof-arm" ||
    template === "4-dof-arm" ||
    template === "gimbal" ||
    template === "discobolus-a6" ||
    template === "kouros-s5" ||
    template === "laocoon-b8" ||
    template === "hera-m6" ||
    template === "apollo-g2"
  ) {
    return "arm";
  }
  if (
    template === "diff-drive" ||
    template === "canonical-mock-rover" ||
    template === "lagari-r2" ||
    template === "nike-r2"
  ) {
    return "mobile";
  }
  return "other";
}

export function extractProjectSummary(project: StoredStudioProject): {
  readonly valid: boolean;
  readonly physicsEngine: PhysicsEngine;
  readonly engineLabel: string;
  readonly componentCount: number;
  readonly frameCount: number;
  readonly designRef: string | null;
  readonly templateLabel: string;
} {
  const parsed = validateRobotConfigYaml(project.robotYaml);
  const template = project.manifest.project.template ?? "custom";
  const templateLabels: Record<string, string> = {
    "discobolus-a6": "6-DOF Arm",
    "kouros-s5": "5-DOF Arm",
    "laocoon-b8": "2×4-DOF Bimanual",
    "lagari-r2": "Diff-Drive AMR",
    "nike-r2": "Diff-Drive AMR",
    "hera-m6": "Mobile Manipulator",
    "apollo-g2": "2-Axis Gimbal",
    "6-dof-arm": "6-DOF",
    "4-dof-arm": "4-DOF",
    "diff-drive": "Diff-Drive",
    "canonical-mock-rover": "Rover",
    gimbal: "Gimbal",
    "single-sim-motor": "Sim Motor",
    "blank-robot": "Blank",
    blank: "Blank",
  };
  const physicsEngine: PhysicsEngine = parsed.ok ? parsed.config.physics_engine : "kinematic";
  const engineLabel =
    physicsEngine === "mujoco" || physicsEngine === "pybullet" ? "HIYELX Forge" : "HIYELX Pulse";
  const frameCount = parsed.ok
    ? parsed.config.components.filter((c) => c.frame !== undefined).length
    : 0;
  return {
    valid: parsed.ok,
    physicsEngine,
    engineLabel,
    componentCount: parsed.ok ? parsed.config.components.length : 0,
    frameCount,
    designRef: parsed.ok ? (parsed.config.robot.design_ref ?? null) : null,
    templateLabel: templateLabels[template] ?? "Custom",
  };
}

export function buildProjectSnapshotFromRobotTemplate(options: {
  readonly projectId: string;
  readonly projectName: string;
  readonly templateSlug: string;
  readonly template: RobotTemplateSpec;
  readonly physicsEngine?: PhysicsEngine;
  readonly updatedAt: string;
}): StoredStudioProject {
  const { projectId, projectName, templateSlug, template } = options;
  const manifest = projectManifestSchema.parse({
    schema_version: "1",
    project: {
      id: projectId,
      name: projectName,
      version: "1.0.0",
      description: template.summary,
      template: templateSlug,
    },
    workspace: {
      robot_config: "robot/robot.yaml",
      graph_file: "robot/connections/graph.yaml",
      layout_file: "robot/connections/layout.yaml",
      default_profile: "sim",
    },
    profiles: {
      sim: {
        description: "Deterministic local simulation profile",
        overrides: "configs/sim.yaml",
      },
      dev: {
        description: "Local developer profile",
        overrides: "configs/dev.yaml",
      },
    },
    runtime: {
      min_version: "1.0.0",
      robot_schema_version: "2",
    },
  });

  const robotDoc = {
    schema_version: "2",
    backend: "sim",
    physics_engine: options.physicsEngine ?? "kinematic",
    robot: {
      id: projectId,
      name: projectName,
      version: "1.0.0",
      ...(template.designRef ? { design_ref: template.designRef } : {}),
    },
    runtime: {
      tick_rate_hz: 50.0,
      log_level: "INFO",
      history_retention_days: 7,
    },
    components: template.components.map((c) => ({
      id: c.suggestedId,
      category: c.category,
      model: c.model,
      ...(c.dependsOn.length > 0 ? { depends_on: [...c.dependsOn] } : {}),
      ...(c.bindTo ? { bind_to: { ...c.bindTo } } : {}),
      settings: { ...c.settings },
    })),
  };

  const robotYaml = `# ${projectName} — HIYELX Curated Robot Configuration\n${stringifyYaml(robotDoc)}`;

  const nodes = template.components.map((c) => ({
    id: c.suggestedId,
    kind: c.category === "actuator" ? "actuator" : "sensor",
    label: c.suggestedId.replace(/_/g, " "),
    component_id: c.suggestedId,
    category: c.category,
    model: c.model,
  }));

  const edges: Array<{
    readonly id: string;
    readonly source: string;
    readonly target: string;
    readonly kind: "dependency";
  }> = [];
  for (const c of template.components) {
    for (const dep of c.dependsOn) {
      edges.push({
        id: `dep-${dep}-${c.suggestedId}`,
        source: dep,
        target: c.suggestedId,
        kind: "dependency",
      });
    }
  }

  const positions: Record<string, { readonly x: number; readonly y: number }> = {};
  template.components.forEach((c, idx) => {
    positions[c.suggestedId] = {
      x: 80 + (idx % 4) * 230,
      y: 110 + Math.floor(idx / 4) * 155,
    };
  });

  return {
    id: projectId,
    manifest,
    robotYaml,
    graphYaml: stringifyYaml({ schema_version: "1", nodes, edges }),
    layout: {
      schema_version: "1",
      positions,
    },
    updatedAt: options.updatedAt,
  };
}

/**
 * Fresh workspaces start clean with 0 pre-seeded machines.
 * Engineers provision machines intentionally and bind a HIYELX robot platform inside Configure.
 */
export function createDefaultProjectLibrary(): readonly StoredStudioProject[] {
  return [];
}

/**
 * Transient blank project snapshot used only to keep editor buffers initialized while
 * the workspace has 0 provisioned machines. Never saved to the Fleet list.
 */
export function createBlankFallbackProject(): StoredStudioProject {
  const snap = createV1ProjectSnapshot({
    projectId: "__empty_workspace__",
    projectName: "Unprovisioned Workspace",
    template: "blank",
    physicsEngine: "kinematic",
  });
  return {
    id: snap.manifest.project.id,
    manifest: snap.manifest,
    robotYaml: snap.robotYaml,
    graphYaml: snap.graphYaml,
    layout: snap.layout,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Seeded 5-robot reference project library for explicit test fixtures.
 */
export function createDemoProjectLibrary(): readonly StoredStudioProject[] {
  const now = new Date();
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

  const specs: readonly {
    readonly projectId: string;
    readonly projectName: string;
    readonly templateId: string;
    readonly templateSlug: string;
    readonly ageMins: number;
  }[] = [
    {
      projectId: "hiyelx-discobolus-a6",
      projectName: "HIYELX Discobolus A6",
      templateId: "tpl-hiyelx-discobolus-a6",
      templateSlug: "discobolus-a6",
      ageMins: 2,
    },
    {
      projectId: "hiyelx-kouros-s5",
      projectName: "HIYELX Kouros S5",
      templateId: "tpl-hiyelx-kouros-s5",
      templateSlug: "kouros-s5",
      ageMins: 45,
    },
    {
      projectId: "hiyelx-laocoon-b8",
      projectName: "HIYELX Laocoon B8",
      templateId: "tpl-hiyelx-laocoon-b8",
      templateSlug: "laocoon-b8",
      ageMins: 120,
    },
    {
      projectId: "hiyelx-lagari-r2",
      projectName: "HIYELX Lagari R2",
      templateId: "tpl-hiyelx-lagari-r2",
      templateSlug: "lagari-r2",
      ageMins: 240,
    },
    {
      projectId: "hiyelx-hera-m6",
      projectName: "HIYELX Hera M6",
      templateId: "tpl-hiyelx-hera-m6",
      templateSlug: "hera-m6",
      ageMins: 720,
    },
  ];

  const projects: StoredStudioProject[] = [];
  for (const s of specs) {
    const tpl = findRobotTemplate(s.templateId);
    if (!tpl) continue;
    projects.push(
      buildProjectSnapshotFromRobotTemplate({
        projectId: s.projectId,
        projectName: s.projectName,
        templateSlug: s.templateSlug,
        template: tpl,
        physicsEngine: "kinematic",
        updatedAt: minsAgo(s.ageMins),
      }),
    );
  }
  return projects;
}

export function loadProjectLibrary(): readonly StoredStudioProject[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultProjectLibrary();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return createDefaultProjectLibrary();
    }
    return parsed as StoredStudioProject[];
  } catch {
    return createDefaultProjectLibrary();
  }
}

export function saveProjectLibrary(projects: readonly StoredStudioProject[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // Fallback cleanly when storage quota or private browsing disables localStorage.
  }
}

export function makeUniqueProjectId(baseId: string, existing: readonly StoredStudioProject[]): string {
  const clean =
    baseId
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "hiyelx-robot";
  const used = new Set(existing.map((p) => p.id));
  if (!used.has(clean)) return clean;
  let suffix = 2;
  while (used.has(`${clean}-${suffix}`)) {
    suffix += 1;
  }
  return `${clean}-${suffix}`;
}

export function buildProjectFromV1Template(
  existing: readonly StoredStudioProject[],
  options: {
    readonly projectName: string;
    readonly template: V1RobotTemplate;
    readonly physicsEngine: V1PhysicsEngine;
    readonly tickRateHz?: number;
    readonly description?: string;
  },
): StoredStudioProject {
  const id = makeUniqueProjectId(options.projectName, existing);
  const bundle = createV1ProjectSnapshot({
    projectId: id,
    projectName: options.projectName,
    template: options.template,
    physicsEngine: options.physicsEngine,
    ...(options.tickRateHz !== undefined ? { tickRateHz: options.tickRateHz } : {}),
    ...(options.description !== undefined ? { description: options.description } : {}),
  });
  return {
    id,
    manifest: bundle.manifest,
    robotYaml: bundle.robotYaml,
    graphYaml: bundle.graphYaml,
    layout: bundle.layout,
    updatedAt: new Date().toISOString(),
  };
}

export function buildProjectFromStarter(
  existing: readonly StoredStudioProject[],
  template: StarterTemplate,
): StoredStudioProject {
  const id = makeUniqueProjectId(`hiyelx-${template}`, existing);
  const bundle = createStarterProjectSnapshot(template, id, `HIYELX ${template}`);
  return {
    id,
    manifest: bundle.manifest,
    robotYaml: bundle.robotYaml,
    graphYaml: bundle.graphYaml,
    layout: bundle.layout,
    updatedAt: new Date().toISOString(),
  };
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Math.max(0, Date.now() - Date.parse(iso));
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
