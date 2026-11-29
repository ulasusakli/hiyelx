import {
  createStarterProjectSnapshot,
  createV1ProjectSnapshot,
  type CanvasLayoutDocument,
  type ProjectManifest,
  type StarterTemplate,
  type V1PhysicsEngine,
  type V1RobotTemplate,
} from "@hiyelx/project-engine";
import { validateRobotConfigYaml, type PhysicsEngine } from "@hiyelx/config-engine";

export type ProjectCategory = "arm" | "mobile" | "other";

export interface StoredStudioProject {
  readonly id: string;
  readonly manifest: ProjectManifest;
  readonly robotYaml: string;
  readonly graphYaml: string;
  readonly layout: CanvasLayoutDocument;
  readonly updatedAt: string;
}

const STORAGE_KEY = "hiyelx.studio.projects.v2";

export function classifyProjectCategory(template: string | null | undefined): ProjectCategory {
  if (template === "6-dof-arm" || template === "4-dof-arm" || template === "gimbal") {
    return "arm";
  }
  if (template === "diff-drive" || template === "canonical-mock-rover") {
    return "mobile";
  }
  return "other";
}

export function extractProjectSummary(project: StoredStudioProject): {
  readonly valid: boolean;
  readonly physicsEngine: PhysicsEngine;
  readonly componentCount: number;
  readonly templateLabel: string;
} {
  const parsed = validateRobotConfigYaml(project.robotYaml);
  const template = project.manifest.project.template ?? "custom";
  const templateLabels: Record<string, string> = {
    "6-dof-arm": "6-DOF",
    "4-dof-arm": "4-DOF",
    "diff-drive": "Diff-Drive",
    "canonical-mock-rover": "Rover",
    gimbal: "Gimbal",
    "single-sim-motor": "Sim Motor",
    "blank-robot": "Blank",
    blank: "Blank",
  };
  return {
    valid: parsed.ok,
    physicsEngine: parsed.ok ? parsed.config.physics_engine : "kinematic",
    componentCount: parsed.ok ? parsed.config.components.length : 0,
    templateLabel: templateLabels[template] ?? "Custom",
  };
}

export function createDefaultProjectLibrary(): readonly StoredStudioProject[] {
  const now = new Date();
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

  const arm6 = createV1ProjectSnapshot({
    projectId: "assembly-arm-6dof",
    projectName: "Assembly Arm 6-DOF",
    template: "6-dof-arm",
    physicsEngine: "kinematic",
  });
  const arm4 = createV1ProjectSnapshot({
    projectId: "lab-manipulator-4dof",
    projectName: "Lab Manipulator 4-DOF",
    template: "4-dof-arm",
    physicsEngine: "kinematic",
  });
  const rover = createStarterProjectSnapshot(
    "canonical-mock-rover",
    "hiyelx-rover-01",
    "HIYELX Canonical Rover",
  );
  const gimbal = createV1ProjectSnapshot({
    projectId: "optical-gimbal-2axis",
    projectName: "Optical Gimbal 2-Axis",
    template: "gimbal",
    physicsEngine: "kinematic",
  });

  return [
    {
      id: arm6.manifest.project.id,
      manifest: arm6.manifest,
      robotYaml: arm6.robotYaml,
      graphYaml: arm6.graphYaml,
      layout: arm6.layout,
      updatedAt: minsAgo(2),
    },
    {
      id: arm4.manifest.project.id,
      manifest: arm4.manifest,
      robotYaml: arm4.robotYaml,
      graphYaml: arm4.graphYaml,
      layout: arm4.layout,
      updatedAt: minsAgo(60),
    },
    {
      id: rover.manifest.project.id,
      manifest: rover.manifest,
      robotYaml: rover.robotYaml,
      graphYaml: rover.graphYaml,
      layout: rover.layout,
      updatedAt: minsAgo(360),
    },
    {
      id: gimbal.manifest.project.id,
      manifest: gimbal.manifest,
      robotYaml: gimbal.robotYaml,
      graphYaml: gimbal.graphYaml,
      layout: gimbal.layout,
      updatedAt: minsAgo(1440),
    },
  ];
}

export function loadProjectLibrary(): readonly StoredStudioProject[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultProjectLibrary();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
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
