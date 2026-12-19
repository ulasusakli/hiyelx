import { stringify as stringifyYaml } from "yaml";
import type { LibraryDesignDetail } from "@hiyelx/api-client";
import { validateRobotConfigYaml, type PhysicsEngine } from "@hiyelx/config-engine";
import {
  buildKinematicChainFromRobotConfig,
  extractKinematicGroupsFromRobotConfig,
  getChainMaxReachM,
  getDefaultJointPositions,
  resolveMachineFrameTree,
  type JointPositions,
  type KinematicChainSpec,
  type MachineFrameTreeResult,
} from "@hiyelx/kinematics-engine";
import type { CompanionLimbStageInput } from "../simulation/WebGLRobotStage.tsx";
import { resolveRobotDesignForConfig } from "./designCatalogStore.ts";

export type Vec3Tuple = readonly [number, number, number];

export interface UrdfVisualPrimitive {
  readonly kind: "box" | "cylinder" | "sphere" | "mesh";
  readonly originXyz: Vec3Tuple;
  readonly originRpy: Vec3Tuple;
  readonly sizeXyz?: Vec3Tuple;
  readonly radiusM?: number;
  readonly lengthM?: number;
  readonly meshFilename?: string;
  readonly meshScale?: Vec3Tuple;
  readonly colorHex?: string;
  readonly opacity?: number;
}

export interface UrdfParsedLink {
  readonly name: string;
  readonly visuals: readonly UrdfVisualPrimitive[];
  readonly massKg: number | null;
}

export interface UrdfParsedJoint {
  readonly name: string;
  readonly type: "revolute" | "continuous" | "prismatic" | "fixed";
  readonly parent: string;
  readonly child: string;
  readonly originXyz: Vec3Tuple;
  readonly originRpy: Vec3Tuple;
  readonly axisXyz: Vec3Tuple;
  readonly lower: number;
  readonly upper: number;
  readonly maxVelocity: number;
  readonly maxEffort: number;
}

export interface UrdfParseSuccess {
  readonly ok: true;
  readonly robotName: string;
  readonly rootLink: string;
  readonly links: readonly UrdfParsedLink[];
  readonly joints: readonly UrdfParsedJoint[];
  readonly actuatedCount: number;
  readonly mountCount: number;
  readonly meshRefCount: number;
  readonly warnings: readonly string[];
  readonly design: LibraryDesignDetail;
  readonly generatedRobotYaml: string;
}

export interface UrdfParseFailure {
  readonly ok: false;
  readonly error: string;
}

export type UrdfParseResult = UrdfParseSuccess | UrdfParseFailure;

export interface StarterUrdfTemplate {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly summary: string;
  readonly xml: string;
}

function parseVec3(raw: string | null | undefined, fallback: Vec3Tuple): Vec3Tuple {
  if (!raw) return fallback;
  const parts = raw
    .trim()
    .split(/\s+/)
    .map((v) => Number(v));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return fallback;
  }
  return [parts[0]!, parts[1]!, parts[2]!];
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n * 255)));
}

function parseRgba(
  raw: string | null | undefined,
): { readonly hex: string; readonly opacity: number } | null {
  if (!raw) return null;
  const parts = raw
    .trim()
    .split(/\s+/)
    .map((v) => Number(v));
  if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) {
    return null;
  }
  const r = clampByte(parts[0]!).toString(16).padStart(2, "0");
  const g = clampByte(parts[1]!).toString(16).padStart(2, "0");
  const b = clampByte(parts[2]!).toString(16).padStart(2, "0");
  const a = parts.length >= 4 && Number.isFinite(parts[3]) ? Math.max(0.1, Math.min(1, parts[3]!)) : 1;
  return { hex: `#${r}${g}${b}`, opacity: a };
}

function slugify(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length >= 2 ? cleaned.slice(0, 48) : "custom-robot";
}

function directChildrenByTag(parent: Element, tagName: string): Element[] {
  const target = tagName.toLowerCase();
  return Array.from(parent.children).filter((el) => el.tagName.toLowerCase() === target);
}

function firstChildByTag(parent: Element, tagName: string): Element | null {
  const target = tagName.toLowerCase();
  return Array.from(parent.children).find((el) => el.tagName.toLowerCase() === target) ?? null;
}

function inferMeshFormat(filename: string): "stl" | "glb" | "gltf" | "obj" | undefined {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".stl")) return "stl";
  if (lower.endsWith(".glb")) return "glb";
  if (lower.endsWith(".gltf")) return "gltf";
  if (lower.endsWith(".obj")) return "obj";
  return undefined;
}

/**
 * Parses a URDF XML string fully offline in the browser, extracting links,
 * primitive/mesh visuals, materials, joints, mounts, a `LibraryDesignDetail`,
 * and a ready-to-bind `robot.yaml` v2 configuration.
 */
export function parseUrdfDocument(
  xmlText: string,
  opts: {
    readonly friendlyName?: string;
    readonly workspaceSlug?: string;
    readonly filename?: string;
    readonly physicsEngine?: PhysicsEngine;
  } = {},
): UrdfParseResult {
  const trimmed = xmlText.trim();
  if (!trimmed) {
    return { ok: false, error: "Paste or upload a URDF XML document to preview it in 3D." };
  }
  if (typeof DOMParser === "undefined") {
    return { ok: false, error: "XML parser is unavailable in this environment." };
  }

  const doc = new DOMParser().parseFromString(trimmed, "application/xml");
  const parseErr = doc.querySelector("parsererror");
  if (parseErr) {
    const firstLine = (parseErr.textContent ?? "Invalid XML syntax.")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !l.toLowerCase().includes("this page contains"));
    return { ok: false, error: `URDF XML error: ${firstLine ?? "Check closing tags and quotes."}` };
  }

  const robotEl = doc.querySelector("robot");
  if (!robotEl) {
    return { ok: false, error: "Missing <robot name=\"...\"> root element." };
  }

  // Top-level named <material> definitions
  const globalMaterials = new Map<string, { readonly hex: string; readonly opacity: number }>();
  for (const matEl of directChildrenByTag(robotEl, "material")) {
    const name = matEl.getAttribute("name")?.trim();
    const colorEl = firstChildByTag(matEl, "color");
    const parsed = parseRgba(colorEl?.getAttribute("rgba"));
    if (name && parsed) {
      globalMaterials.set(name, parsed);
    }
  }

  const linkEls = directChildrenByTag(robotEl, "link");
  if (linkEls.length === 0) {
    return { ok: false, error: "URDF must contain at least one <link name=\"...\"> element." };
  }

  const warnings: string[] = [];
  const links: UrdfParsedLink[] = [];
  const linkNameSet = new Set<string>();
  let meshRefCount = 0;

  for (const linkEl of linkEls) {
    const name = linkEl.getAttribute("name")?.trim() ?? "";
    if (!name) continue;
    if (linkNameSet.has(name)) {
      warnings.push(`Duplicate link "${name}" ignored.`);
      continue;
    }
    linkNameSet.add(name);

    const visuals: UrdfVisualPrimitive[] = [];
    for (const visEl of directChildrenByTag(linkEl, "visual")) {
      const originEl = firstChildByTag(visEl, "origin");
      const geomEl = firstChildByTag(visEl, "geometry");
      if (!geomEl) continue;

      const originXyz = parseVec3(originEl?.getAttribute("xyz"), [0, 0, 0]);
      const originRpy = parseVec3(originEl?.getAttribute("rpy"), [0, 0, 0]);

      let color: { readonly hex: string; readonly opacity: number } | null = null;
      const matEl = firstChildByTag(visEl, "material");
      if (matEl) {
        const inlineColor = parseRgba(firstChildByTag(matEl, "color")?.getAttribute("rgba"));
        const matName = matEl.getAttribute("name")?.trim() ?? "";
        color = inlineColor ?? (matName ? (globalMaterials.get(matName) ?? null) : null);
        if (matName && inlineColor && !globalMaterials.has(matName)) {
          globalMaterials.set(matName, inlineColor);
        }
      }

      const boxEl = firstChildByTag(geomEl, "box");
      const cylEl = firstChildByTag(geomEl, "cylinder");
      const sphEl = firstChildByTag(geomEl, "sphere");
      const meshEl = firstChildByTag(geomEl, "mesh");

      if (boxEl) {
        const sizeXyz = parseVec3(boxEl.getAttribute("size"), [0.06, 0.06, 0.06]);
        visuals.push({
          kind: "box",
          originXyz,
          originRpy,
          sizeXyz: [
            Math.max(0.004, Math.abs(sizeXyz[0])),
            Math.max(0.004, Math.abs(sizeXyz[1])),
            Math.max(0.004, Math.abs(sizeXyz[2])),
          ],
          colorHex: color?.hex,
          opacity: color?.opacity,
        });
      } else if (cylEl) {
        const r = Number(cylEl.getAttribute("radius") ?? "0.03");
        const l = Number(cylEl.getAttribute("length") ?? "0.1");
        visuals.push({
          kind: "cylinder",
          originXyz,
          originRpy,
          radiusM: Number.isFinite(r) && r > 0 ? r : 0.03,
          lengthM: Number.isFinite(l) && l > 0 ? l : 0.1,
          colorHex: color?.hex,
          opacity: color?.opacity,
        });
      } else if (sphEl) {
        const r = Number(sphEl.getAttribute("radius") ?? "0.03");
        visuals.push({
          kind: "sphere",
          originXyz,
          originRpy,
          radiusM: Number.isFinite(r) && r > 0 ? r : 0.03,
          colorHex: color?.hex,
          opacity: color?.opacity,
        });
      } else if (meshEl) {
        const filename = meshEl.getAttribute("filename")?.trim() ?? "";
        const scale = parseVec3(meshEl.getAttribute("scale"), [1, 1, 1]);
        meshRefCount += 1;
        visuals.push({
          kind: "mesh",
          originXyz,
          originRpy,
          meshFilename: filename,
          meshScale: scale,
          colorHex: color?.hex,
          opacity: color?.opacity,
        });
      }
    }

    const inertialEl = firstChildByTag(linkEl, "inertial");
    const massAttr = inertialEl ? firstChildByTag(inertialEl, "mass")?.getAttribute("value") : null;
    const massVal = massAttr ? Number(massAttr) : NaN;

    links.push({
      name,
      visuals,
      massKg: Number.isFinite(massVal) && massVal > 0 ? massVal : null,
    });
  }

  if (links.length === 0) {
    return { ok: false, error: "Every <link> element must have a non-empty name attribute." };
  }

  const childLinks = new Set<string>();
  const joints: UrdfParsedJoint[] = [];
  const mounts: LibraryDesignDetail["mounts"] = [];
  const defaultBindings: Record<string, string> = {};

  for (const jointEl of directChildrenByTag(robotEl, "joint")) {
    const jname = jointEl.getAttribute("name")?.trim() ?? "";
    const rawType = (jointEl.getAttribute("type") ?? "fixed").trim().toLowerCase();
    const type: UrdfParsedJoint["type"] =
      rawType === "revolute" ||
      rawType === "continuous" ||
      rawType === "prismatic" ||
      rawType === "fixed"
        ? rawType
        : "fixed";
    const parent = firstChildByTag(jointEl, "parent")?.getAttribute("link")?.trim() ?? "";
    const child = firstChildByTag(jointEl, "child")?.getAttribute("link")?.trim() ?? "";
    if (!jname || !parent || !child) {
      warnings.push(`Skipped incomplete <joint${jname ? ` name="${jname}"` : ""}>.`);
      continue;
    }
    if (!linkNameSet.has(parent) || !linkNameSet.has(child)) {
      warnings.push(`Joint "${jname}" references unknown link (${parent} → ${child}).`);
      continue;
    }
    childLinks.add(child);

    const originEl = firstChildByTag(jointEl, "origin");
    const axisEl = firstChildByTag(jointEl, "axis");
    const limitEl = firstChildByTag(jointEl, "limit");
    const originXyz = parseVec3(originEl?.getAttribute("xyz"), [0, 0, 0]);
    const originRpy = parseVec3(originEl?.getAttribute("rpy"), [0, 0, 0]);
    const axisXyz = parseVec3(axisEl?.getAttribute("xyz"), [0, 0, 1]);
    const lowerRaw = Number(limitEl?.getAttribute("lower") ?? "-3.1416");
    const upperRaw = Number(limitEl?.getAttribute("upper") ?? "3.1416");
    const velRaw = Number(limitEl?.getAttribute("velocity") ?? "3.1416");
    const effRaw = Number(limitEl?.getAttribute("effort") ?? "8.0");

    joints.push({
      name: jname,
      type,
      parent,
      child,
      originXyz,
      originRpy,
      axisXyz,
      lower: Number.isFinite(lowerRaw) ? lowerRaw : -3.1416,
      upper: Number.isFinite(upperRaw) ? upperRaw : 3.1416,
      maxVelocity: Number.isFinite(velRaw) && velRaw > 0 ? velRaw : 3.1416,
      maxEffort: Number.isFinite(effRaw) && effRaw > 0 ? effRaw : 8.0,
    });

    if (type === "fixed") {
      mounts.push({
        name: child,
        parent_link: parent,
        origin_xyz: [...originXyz],
        origin_rpy: [...originRpy],
        accepted_categories: ["vision", "spatial", "feedback", "actuator"],
      });
    } else {
      const lowered = jname.toLowerCase();
      defaultBindings[jname] = lowered.includes("wheel")
        ? "sim.bldc"
        : lowered.includes("gripper") || lowered.includes("jaw")
          ? "sim.gripper"
          : "sim.servo";
    }
  }

  if (meshRefCount > 0) {
    warnings.push(
      `${meshRefCount} external mesh reference(s) shown as wireframe placeholders. Upload a .zip package below to attach STL/GLB files.`,
    );
  }

  const rootLink = links.find((l) => !childLinks.has(l.name))?.name ?? links[0]!.name;
  const actuated = joints.filter((j) => j.type !== "fixed");
  const hasWheel = actuated.some((j) => j.name.toLowerCase().includes("wheel"));
  const hasLeft = actuated.some((j) => j.name.toLowerCase().includes("left"));
  const hasRight = actuated.some((j) => j.name.toLowerCase().includes("right"));
  const archetype: LibraryDesignDetail["archetype"] = hasWheel
    ? "amr_diff"
    : hasLeft && hasRight
      ? "bimanual"
      : "arm";

  const robotName = robotEl.getAttribute("name")?.trim() || "custom_robot";
  const displayName = opts.friendlyName?.trim() || robotName.replace(/[_-]+/g, " ");
  const designId = slugify(opts.friendlyName?.trim() || robotName);
  const wsSlug = slugify(opts.workspaceSlug ?? "workspace");
  const ref = `workspace/${wsSlug}/${designId}@1.0.0`;

  const design: LibraryDesignDetail = {
    ref,
    id: designId,
    name: displayName,
    version: "1.0.0",
    archetype,
    visibility: "workspace",
    owner_workspace_id: wsSlug,
    forked_from: null,
    author: wsSlug,
    publisher: wsSlug,
    tags: ["custom", "urdf", `${actuated.length}-dof`],
    license: "Apache-2.0",
    sha256: `urdf${Date.now().toString(16).slice(-8)}`,
    verified: true,
    source_provider: "browser_urdf_import",
    description: `Custom URDF ${opts.filename ? `(${opts.filename})` : "authored in Studio"} · ${links.length} links, ${actuated.length} actuated joints.`,
    root_link: rootLink,
    floating_base: hasWheel,
    mesh_url_prefix: `/api/v1/library/mesh/workspace/${wsSlug}/${designId}/1.0.0`,
    kinematic_groups:
      actuated.length > 0
        ? {
            primary: {
              joints: actuated.map((j) => j.name),
              end_effector_link: actuated[actuated.length - 1]!.child,
              role: hasWheel ? "mobile_base" : "manipulator",
            },
          }
        : {},
    mounts,
    links: links.map((link) => ({
      name: link.name,
      mass_kg: link.massKg,
      has_collision_override: false,
      visuals: link.visuals.map((v) => ({
        kind: v.kind,
        origin_xyz: [...v.originXyz],
        origin_rpy: [...v.originRpy],
        ...(v.sizeXyz ? { size_xyz: [...v.sizeXyz] } : {}),
        ...(typeof v.radiusM === "number" ? { radius_m: v.radiusM } : {}),
        ...(typeof v.lengthM === "number" ? { length_m: v.lengthM } : {}),
        ...(v.meshFilename ? { mesh_filename: v.meshFilename } : {}),
        ...(v.meshScale ? { mesh_scale: [...v.meshScale] } : {}),
        ...(v.meshFilename && inferMeshFormat(v.meshFilename)
          ? { mesh_format: inferMeshFormat(v.meshFilename) }
          : {}),
      })),
    })),
    joints: joints.map((j) => ({
      name: j.name,
      joint_type: j.type,
      parent_link: j.parent,
      child_link: j.child,
      origin_xyz: [...j.originXyz],
      origin_rpy: [...j.originRpy],
      axis_xyz: [...j.axisXyz],
      lower: j.lower,
      upper: j.upper,
      max_velocity: j.maxVelocity,
      max_effort: j.maxEffort,
    })),
    default_bindings: defaultBindings,
  };

  const components = actuated.map((j, idx) => {
    const model = defaultBindings[j.name] ?? "sim.servo";
    const lowerDeg = Number(((j.lower * 180) / Math.PI).toFixed(1));
    const upperDeg = Number(((j.upper * 180) / Math.PI).toFixed(1));
    const speedDeg = Number(Math.max(15, (j.maxVelocity * 180) / Math.PI).toFixed(1));
    return {
      id: j.name,
      category: "actuator",
      model,
      bind_to: { joint: j.name },
      settings:
        model === "sim.gripper"
          ? { min_aperture_m: 0.0, max_aperture_m: 0.08, max_force_n: 25.0 }
          : {
              ...(model !== "sim.servo" ? { bus_id: idx + 1 } : {}),
              min_angle_deg: lowerDeg < upperDeg ? lowerDeg : -180,
              max_angle_deg: lowerDeg < upperDeg ? upperDeg : 180,
              max_speed_deg_per_s: speedDeg,
              max_torque_nm: Number(Math.max(0.5, j.maxEffort).toFixed(2)),
            },
    };
  });

  const yamlDoc = {
    schema_version: "2",
    backend: "sim",
    physics_engine: opts.physicsEngine ?? "kinematic",
    robot: {
      id: `${designId}-robot`,
      name: displayName,
      version: "1.0.0",
      design_ref: ref,
    },
    runtime: {
      tick_rate_hz: 100.0,
      log_level: "INFO",
      history_retention_days: 7,
    },
    components,
  };

  return {
    ok: true,
    robotName,
    rootLink,
    links,
    joints,
    actuatedCount: actuated.length,
    mountCount: mounts.length,
    meshRefCount,
    warnings,
    design,
    generatedRobotYaml: `# Auto-bound from custom URDF (${ref})\n${stringifyYaml(yamlDoc)}`,
  };
}

export const STARTER_URDF_TEMPLATES: readonly StarterUrdfTemplate[] = [
  {
    id: "custom-arm-3dof",
    name: "3-DOF Custom Arm",
    tag: "ARM · 3 REVOLUTE",
    summary: "Compact articulated arm with waist yaw, shoulder pitch, elbow pitch, and tool0 flange.",
    xml: `<?xml version="1.0"?>
<robot name="custom_arm_3dof">
  <material name="graphite"><color rgba="0.12 0.16 0.23 1.0"/></material>
  <material name="ceramic"><color rgba="0.88 0.91 0.95 1.0"/></material>
  <material name="cobalt"><color rgba="0.15 0.39 0.92 1.0"/></material>

  <link name="base_link">
    <visual>
      <origin xyz="0 0 0.035" rpy="0 0 0"/>
      <geometry><cylinder radius="0.095" length="0.07"/></geometry>
      <material name="graphite"/>
    </visual>
  </link>

  <joint name="joint_1" type="revolute">
    <parent link="base_link"/>
    <child link="turret_link"/>
    <origin xyz="0 0 0.07" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-2.8" upper="2.8" effort="24" velocity="3.0"/>
  </joint>

  <link name="turret_link">
    <visual>
      <origin xyz="0 0 0.055" rpy="0 0 0"/>
      <geometry><cylinder radius="0.062" length="0.11"/></geometry>
      <material name="ceramic"/>
    </visual>
    <visual>
      <origin xyz="0 0 0.11" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.044" length="0.09"/></geometry>
      <material name="cobalt"/>
    </visual>
  </link>

  <joint name="joint_2" type="revolute">
    <parent link="turret_link"/>
    <child link="upper_arm_link"/>
    <origin xyz="0 0 0.11" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.65" upper="1.65" effort="20" velocity="2.8"/>
  </joint>

  <link name="upper_arm_link">
    <visual>
      <origin xyz="0 0 0.14" rpy="0 0 0"/>
      <geometry><box size="0.056 0.062 0.28"/></geometry>
      <material name="ceramic"/>
    </visual>
    <visual>
      <origin xyz="0 0 0.28" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.036" length="0.082"/></geometry>
      <material name="graphite"/>
    </visual>
  </link>

  <joint name="joint_3" type="revolute">
    <parent link="upper_arm_link"/>
    <child link="forearm_link"/>
    <origin xyz="0 0 0.28" rpy="0 0.65 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-2.1" upper="2.1" effort="14" velocity="3.4"/>
  </joint>

  <link name="forearm_link">
    <visual>
      <origin xyz="0 0 0.11" rpy="0 0 0"/>
      <geometry><cylinder radius="0.026" length="0.22"/></geometry>
      <material name="ceramic"/>
    </visual>
  </link>

  <joint name="tool0_joint" type="fixed">
    <parent link="forearm_link"/>
    <child link="tool0"/>
    <origin xyz="0 0 0.22" rpy="0 0 0"/>
  </joint>

  <link name="tool0">
    <visual>
      <origin xyz="0 0 0.014" rpy="0 0 0"/>
      <geometry><cylinder radius="0.032" length="0.028"/></geometry>
      <material name="cobalt"/>
    </visual>
  </link>
</robot>`,
  },
  {
    id: "custom-rover-4w",
    name: "4-Wheel Mobile Rover",
    tag: "AMR · 4 CONTINUOUS",
    summary: "Skid-steer wheeled chassis with top LiDAR turret mount and low center of gravity.",
    xml: `<?xml version="1.0"?>
<robot name="custom_rover_4w">
  <material name="chassis"><color rgba="0.88 0.91 0.95 1.0"/></material>
  <material name="tire"><color rgba="0.11 0.14 0.20 1.0"/></material>
  <material name="accent"><color rgba="0.15 0.39 0.92 1.0"/></material>

  <link name="base_link">
    <visual>
      <origin xyz="0 0 0.12" rpy="0 0 0"/>
      <geometry><box size="0.46 0.30 0.09"/></geometry>
      <material name="chassis"/>
    </visual>
    <visual>
      <origin xyz="0.06 0 0.18" rpy="0 0 0"/>
      <geometry><box size="0.26 0.22 0.04"/></geometry>
      <material name="accent"/>
    </visual>
  </link>

  <joint name="front_left_wheel" type="continuous">
    <parent link="base_link"/><child link="fl_wheel_link"/>
    <origin xyz="0.15 0.185 0.075" rpy="0 0 0"/><axis xyz="0 1 0"/>
  </joint>
  <link name="fl_wheel_link">
    <visual>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.075" length="0.055"/></geometry>
      <material name="tire"/>
    </visual>
  </link>

  <joint name="front_right_wheel" type="continuous">
    <parent link="base_link"/><child link="fr_wheel_link"/>
    <origin xyz="0.15 -0.185 0.075" rpy="0 0 0"/><axis xyz="0 1 0"/>
  </joint>
  <link name="fr_wheel_link">
    <visual>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.075" length="0.055"/></geometry>
      <material name="tire"/>
    </visual>
  </link>

  <joint name="rear_left_wheel" type="continuous">
    <parent link="base_link"/><child link="rl_wheel_link"/>
    <origin xyz="-0.15 0.185 0.075" rpy="0 0 0"/><axis xyz="0 1 0"/>
  </joint>
  <link name="rl_wheel_link">
    <visual>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.075" length="0.055"/></geometry>
      <material name="tire"/>
    </visual>
  </link>

  <joint name="rear_right_wheel" type="continuous">
    <parent link="base_link"/><child link="rr_wheel_link"/>
    <origin xyz="-0.15 -0.185 0.075" rpy="0 0 0"/><axis xyz="0 1 0"/>
  </joint>
  <link name="rr_wheel_link">
    <visual>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.075" length="0.055"/></geometry>
      <material name="tire"/>
    </visual>
  </link>

  <joint name="lidar_mount_joint" type="fixed">
    <parent link="base_link"/><child link="lidar_mount"/>
    <origin xyz="0.10 0 0.23" rpy="0 0 0"/>
  </joint>
  <link name="lidar_mount">
    <visual>
      <origin xyz="0 0 0" rpy="0 0 0"/>
      <geometry><cylinder radius="0.042" length="0.055"/></geometry>
      <material name="tire"/>
    </visual>
  </link>
</robot>`,
  },
  {
    id: "custom-gantry-2axis",
    name: "2-Axis Desktop Gantry",
    tag: "CARTESIAN · 2 PRISMATIC",
    summary: "Linear X/Z bridge frame suited for benchtop dispensing, probing, or optical inspection.",
    xml: `<?xml version="1.0"?>
<robot name="custom_gantry_2axis">
  <material name="alu"><color rgba="0.82 0.86 0.91 1.0"/></material>
  <material name="dark"><color rgba="0.14 0.18 0.25 1.0"/></material>
  <material name="cobalt"><color rgba="0.15 0.39 0.92 1.0"/></material>

  <link name="base_link">
    <visual>
      <origin xyz="0 0 0.015" rpy="0 0 0"/>
      <geometry><box size="0.52 0.26 0.03"/></geometry>
      <material name="dark"/>
    </visual>
    <visual>
      <origin xyz="-0.22 0 0.20" rpy="0 0 0"/>
      <geometry><box size="0.04 0.05 0.34"/></geometry>
      <material name="alu"/>
    </visual>
    <visual>
      <origin xyz="0.22 0 0.20" rpy="0 0 0"/>
      <geometry><box size="0.04 0.05 0.34"/></geometry>
      <material name="alu"/>
    </visual>
    <visual>
      <origin xyz="0 0 0.36" rpy="0 0 0"/>
      <geometry><box size="0.48 0.045 0.04"/></geometry>
      <material name="alu"/>
    </visual>
  </link>

  <joint name="x_axis" type="prismatic">
    <parent link="base_link"/><child link="carriage_link"/>
    <origin xyz="0 0 0.36" rpy="0 0 0"/>
    <axis xyz="1 0 0"/>
    <limit lower="-0.16" upper="0.16" effort="18" velocity="0.6"/>
  </joint>
  <link name="carriage_link">
    <visual>
      <origin xyz="0 0.035 0" rpy="0 0 0"/>
      <geometry><box size="0.085 0.05 0.075"/></geometry>
      <material name="cobalt"/>
    </visual>
  </link>

  <joint name="z_axis" type="prismatic">
    <parent link="carriage_link"/><child link="head_link"/>
    <origin xyz="0 0.05 -0.04" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-0.14" upper="0.02" effort="12" velocity="0.5"/>
  </joint>
  <link name="head_link">
    <visual>
      <origin xyz="0 0 -0.06" rpy="0 0 0"/>
      <geometry><cylinder radius="0.02" length="0.14"/></geometry>
      <material name="dark"/>
    </visual>
  </link>
</robot>`,
  },
];

export interface YamlRobotPreviewSuccess {
  readonly ok: true;
  readonly chain: KinematicChainSpec;
  readonly companionLimbs: readonly CompanionLimbStageInput[];
  readonly baseJoints: JointPositions;
  readonly frameTree: MachineFrameTreeResult;
  readonly maxReachM: number;
  readonly designName: string;
  readonly designRef: string | null;
  readonly componentCount: number;
  readonly dofCount: number;
}

export interface YamlRobotPreviewEmpty {
  readonly ok: false;
  readonly error?: string;
  readonly componentCount: number;
  readonly isEmpty: boolean;
}

export type YamlRobotPreviewResult = YamlRobotPreviewSuccess | YamlRobotPreviewEmpty;

/**
 * Resolves a `robot.yaml` v2 string into the exact kinematic chain, companion
 * limbs, and frame tree rendered by `WebGLRobotStage` in light-mode previews.
 */
export function buildRobotPreviewFromYaml(
  yamlText: string,
  customDesigns: readonly LibraryDesignDetail[] = [],
): YamlRobotPreviewResult {
  const parsed = validateRobotConfigYaml(yamlText);
  if (!parsed.ok) {
    const first = parsed.diagnostics[0];
    return {
      ok: false,
      error: first ? `Line ${first.line ?? 1}: ${first.message}` : "Invalid robot.yaml",
      componentCount: 0,
      isEmpty: false,
    };
  }

  const config = parsed.config;
  const design = resolveRobotDesignForConfig(config, customDesigns);
  const groups = extractKinematicGroupsFromRobotConfig(config, design);
  const primaryChain =
    groups.length > 0
      ? groups[0]!.chain
      : buildKinematicChainFromRobotConfig(config, design);

  if (!primaryChain) {
    return {
      ok: false,
      componentCount: config.components.length,
      isEmpty: true,
    };
  }

  const baseJoints = getDefaultJointPositions(primaryChain);
  const companionLimbs: CompanionLimbStageInput[] =
    groups.length > 1
      ? groups.slice(1).map((g) => ({
          groupId: g.groupId,
          chain: g.chain,
          joints: getDefaultJointPositions(g.chain),
          gripperApertureM: g.chain.gripper ? g.chain.gripper.maxApertureM * 0.55 : 0.04,
        }))
      : [];

  const frameTree = resolveMachineFrameTree(config, primaryChain, baseJoints);
  const maxReachM = Math.max(0.42, getChainMaxReachM(primaryChain));
  const totalDof =
    primaryChain.joints.length +
    companionLimbs.reduce((sum, limb) => sum + limb.chain.joints.length, 0);

  return {
    ok: true,
    chain: primaryChain,
    companionLimbs,
    baseJoints,
    frameTree,
    maxReachM,
    designName: design?.name ?? config.robot.name,
    designRef: config.robot.design_ref ?? null,
    componentCount: config.components.length,
    dofCount: totalDof,
  };
}
