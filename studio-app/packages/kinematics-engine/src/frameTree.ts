import type { ComponentFrame, FrameGeometryMm, RobotConfig } from "@hiyelx/config-engine";
import {
  computeForwardKinematicsFrames,
  type JointPositions,
  type KinematicChainSpec,
  type Pose2D,
  type WorkspaceObstacle,
} from "./index.ts";

export type Mat3 = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

export type Vec3 = readonly [number, number, number];

export type FrameVisualKind =
  | "arm"
  | "gripper"
  | "camera"
  | "lidar"
  | "imu"
  | "servo"
  | "generic";

export interface ResolvedFrameGeometryM {
  readonly type: "box" | "sphere" | "capsule";
  readonly xM?: number;
  readonly yM?: number;
  readonly zM?: number;
  readonly rM?: number;
  readonly lM?: number;
}

export interface ResolvedComponentFrame {
  readonly id: string;
  readonly model: string;
  readonly category: string;
  readonly parentId: string;
  readonly depth: number;
  readonly visualKind: FrameVisualKind;
  readonly hasExplicitFrame: boolean;
  /** Local translation relative to parent in millimeters (authored unit). */
  readonly localTranslationMm: Vec3;
  /** World-space origin of this component frame in right-handed Z-up meters. */
  readonly worldPositionM: Vec3;
  /** World-space 3x3 orientation matrix (right-handed Z-up). */
  readonly worldRotation: Mat3;
  /** World-space parent attachment origin (for drawing adapter shafts / links). */
  readonly parentAttachmentPositionM: Vec3;
  /** True when this frame rides an articulated arm's moving wrist flange. */
  readonly attachedToArmTip: boolean;
  /** True when this frame moves with a mobile robot base (AMR / mobile manipulator). */
  readonly attachedToMobileBase: boolean;
  /** True when this component is already rendered by the articulated 3D arm/wheel rig. */
  readonly isArticulatedRigPart: boolean;
  /** Local translation relative to the arm wrist flange (meters) when attachedToArmTip is true. */
  readonly localOffsetFromArmTipM?: Vec3;
  /** Local rotation relative to the arm wrist flange when attachedToArmTip is true. */
  readonly localRotationFromArmTip?: Mat3;
  /** Local translation relative to the mobile base origin (meters) when attachedToMobileBase is true. */
  readonly localOffsetFromBaseM?: Vec3;
  /** Local rotation relative to the mobile base origin when attachedToMobileBase is true. */
  readonly localRotationFromBase?: Mat3;
  /** Optional collision geometry converted to meters. */
  readonly geometryM: ResolvedFrameGeometryM | null;
}

export interface FrameTreeBranch {
  readonly id: string;
  readonly label: string;
  readonly model: string;
  readonly visualKind: FrameVisualKind;
  readonly parentId: string;
  readonly localTranslationMm: Vec3;
  readonly attachedToArmTip: boolean;
  readonly hasGeometry: boolean;
  readonly children: readonly FrameTreeBranch[];
}

export interface MachineFrameTreeResult {
  readonly nodes: readonly ResolvedComponentFrame[];
  readonly nodeById: ReadonlyMap<string, ResolvedComponentFrame>;
  readonly worldTree: readonly FrameTreeBranch[];
  /** Base transform of the primary arm component in world frame (null if no arm component). */
  readonly armBaseTransform: {
    readonly componentId: string;
    readonly positionM: Vec3;
    readonly rotation: Mat3;
  } | null;
  /** Static world-attached frame geometries converted into Motion Planner collision obstacles. */
  readonly plannerObstacles: readonly WorkspaceObstacle[];
  /** True when the machine has an explicit frame-managed gripper component (`sim.gripper`). */
  readonly hasExplicitGripperFrame: boolean;
  /** Active gripper attached to the arm tip via Frame parent, if any. */
  readonly attachedGripperNode: ResolvedComponentFrame | null;
}

const IDENTITY_MAT3: Mat3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

const ZERO_VEC3: Vec3 = [0, 0, 0];

export function multiplyMat3(a: Mat3, b: Mat3): Mat3 {
  const row = (r: 0 | 1 | 2): readonly [number, number, number] => [
    a[r][0] * b[0][0] + a[r][1] * b[1][0] + a[r][2] * b[2][0],
    a[r][0] * b[0][1] + a[r][1] * b[1][1] + a[r][2] * b[2][1],
    a[r][0] * b[0][2] + a[r][1] * b[1][2] + a[r][2] * b[2][2],
  ];
  return [row(0), row(1), row(2)];
}

export function transformPoint(rot: Mat3, trans: Vec3, p: Vec3): Vec3 {
  return [
    rot[0][0] * p[0] + rot[0][1] * p[1] + rot[0][2] * p[2] + trans[0],
    rot[1][0] * p[0] + rot[1][1] * p[1] + rot[1][2] * p[2] + trans[1],
    rot[2][0] * p[0] + rot[2][1] * p[1] + rot[2][2] * p[2] + trans[2],
  ];
}

function rotZ(rad: number): Mat3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [
    [c, -s, 0],
    [s, c, 0],
    [0, 0, 1],
  ];
}

/**
 * Converts a Viam-compatible orientation vector + theta in degrees (`ov_degrees`: `{ x, y, z, th }`)
 * into a right-handed 3×3 rotation matrix.
 *
 * - Default `{ x: 0, y: 0, z: 1, th: 0 }` yields exact identity I₃.
 * - Maps local +Z axis onto unit vector (ox, oy, oz), then rotates by `th` degrees around local +Z.
 */
export function orientationVectorDegreesToMat3(ov: {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly th: number;
}): Mat3 {
  const norm = Math.hypot(ov.x, ov.y, ov.z);
  const ox = norm > 1e-9 ? ov.x / norm : 0;
  const oy = norm > 1e-9 ? ov.y / norm : 0;
  const oz = norm > 1e-9 ? ov.z / norm : 1;
  const thRad = (ov.th * Math.PI) / 180;

  let alignZ: Mat3;
  if (oz >= 1 - 1e-8) {
    alignZ = IDENTITY_MAT3;
  } else if (oz <= -1 + 1e-8) {
    // 180° flip around +X maps +Z -> -Z preserving right-handedness
    alignZ = [
      [1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
    ];
  } else {
    // Rodrigues minimal rotation from k = (0, 0, 1) to o = (ox, oy, oz)
    // v = k × o = (-oy, ox, 0), sin(phi) = |v|, cos(phi) = oz
    const vx = -oy;
    const vy = ox;
    const k = 1 / (1 + oz);
    alignZ = [
      [1 - k * vy * vy, k * vx * vy, vy],
      [k * vx * vy, 1 - k * vx * vx, -vx],
      [-vy, vx, 1 - k * (vx * vx + vy * vy)],
    ];
  }

  return Math.abs(thRad) > 1e-9 ? multiplyMat3(alignZ, rotZ(thRad)) : alignZ;
}

export function classifyFrameVisualKind(model: string, category: string): FrameVisualKind {
  const lower = model.toLowerCase();
  if (lower === "sim.arm" || lower.startsWith("arm.")) return "arm";
  if (lower === "sim.gripper" || lower.includes("gripper")) return "gripper";
  if (category === "vision" || lower.includes("camera")) return "camera";
  if (lower === "sim.range_sensor" || lower.includes("lidar") || lower.includes("range")) {
    return "lidar";
  }
  if (lower === "sim.imu" || lower.includes("imu")) return "imu";
  if (category === "actuator") return "servo";
  return "generic";
}

function mmToM(mm: number): number {
  return Number((mm * 0.001).toFixed(6));
}

function geometryMmToM(geom: FrameGeometryMm | null | undefined): ResolvedFrameGeometryM | null {
  if (!geom) return null;
  return {
    type: geom.type,
    ...(geom.x !== undefined ? { xM: mmToM(geom.x) } : {}),
    ...(geom.y !== undefined ? { yM: mmToM(geom.y) } : {}),
    ...(geom.z !== undefined ? { zM: mmToM(geom.z) } : {}),
    ...(geom.r !== undefined ? { rM: mmToM(geom.r) } : {}),
    ...(geom.l !== undefined ? { lM: mmToM(geom.l) } : {}),
  };
}

function isArmComponent(comp: RobotConfig["components"][number]): boolean {
  return comp.category === "actuator" && (comp.model === "sim.arm" || comp.model.startsWith("arm."));
}

function isWheelComponent(comp: RobotConfig["components"][number]): boolean {
  const lower = comp.id.toLowerCase();
  return (
    lower.includes("wheel") ||
    lower.includes("traction") ||
    lower.includes("drive_motor") ||
    (comp.model === "sim.bldc" && (lower.includes("left") || lower.includes("right")))
  );
}

function getDiscreteJointComponents(
  config: RobotConfig,
): readonly RobotConfig["components"][number][] {
  return config.components.filter(
    (comp) =>
      comp.category === "actuator" &&
      !isWheelComponent(comp) &&
      (comp.model === "sim.servo" ||
        comp.model.startsWith("motor.dynamixel") ||
        comp.model === "sim.bldc" ||
        comp.model === "mock.motor"),
  );
}

function configHasMobileBase(
  config: RobotConfig,
  armChain?: KinematicChainSpec | null,
): boolean {
  if (armChain?.archetype === "mobile_manipulator" || armChain?.archetype === "amr_diff") {
    return true;
  }
  const wheelCount = config.components.filter(isWheelComponent).length;
  if (wheelCount >= 2) return true;
  const ref = (config.robot.design_ref ?? "").toLowerCase();
  return (
    ref.includes("hera-m6") ||
    ref.includes("lagari-r2") ||
    ref.includes("nike-r2") ||
    ref.includes("rover-diff")
  );
}

function isMobileChassisRootComponent(
  comp: RobotConfig["components"][number],
  discreteJointIdSet: ReadonlySet<string>,
): boolean {
  if (isArmComponent(comp) || isWheelComponent(comp) || discreteJointIdSet.has(comp.id)) {
    return true;
  }
  if (comp.category === "spatial" || comp.category === "feedback") return true;
  const lower = comp.id.toLowerCase();
  return /chassis|base_imu|base|rover|amr|imu|lidar|wheel|encoder|arm/i.test(lower);
}

/**
 * Resolves the complete right-handed SE(3) Frame Tree (`World -> Parent -> Child`) for a machine.
 *
 * Single source of truth shared by:
 * - 3D Scene rendering (`WebGLRobotStage` + `WorldFrameTreeOverlay`)
 * - Motion Planner collision obstacles (world-attached `frame.geometry` volumes)
 * - Builder Flowchart hierarchy badges & Python Connect summary
 */
export function resolveMachineFrameTree(
  config: RobotConfig | null | undefined,
  armChain?: KinematicChainSpec | null,
  activeJoints?: JointPositions,
  basePose2D?: Pose2D | null,
): MachineFrameTreeResult {
  if (!config || config.components.length === 0) {
    return {
      nodes: [],
      nodeById: new Map(),
      worldTree: [],
      armBaseTransform: null,
      plannerObstacles: [],
      hasExplicitGripperFrame: false,
      attachedGripperNode: null,
    };
  }

  // Only include frame-addressable scene resources:
  // - Every component with an explicit `frame`, PLUS
  // - Any integrated arm, gripper, camera, lidar, or IMU component.
  // (Individual URDF-joint servos bound via `bind_to.joint` are already part of the articulated arm rig.)
  const sceneComponents = config.components.filter((comp) => {
    if (comp.frame) return true;
    if (comp.bind_to?.joint) return false;
    const kind = classifyFrameVisualKind(comp.model, comp.category);
    return (
      kind === "arm" ||
      kind === "gripper" ||
      kind === "camera" ||
      kind === "lidar" ||
      kind === "imu"
    );
  });

  const compById = new Map(sceneComponents.map((c) => [c.id, c]));
  const integratedArmComp = sceneComponents.find(isArmComponent) ?? null;
  const discreteJointComps = getDiscreteJointComponents(config);
  const discreteJointIdSet = new Set(discreteJointComps.map((c) => c.id));
  const wheelIdSet = new Set(config.components.filter(isWheelComponent).map((c) => c.id));
  const discreteArmTipComp =
    !integratedArmComp && discreteJointComps.length >= 2
      ? discreteJointComps[discreteJointComps.length - 1]!
      : null;
  const primaryArmComp = integratedArmComp ?? discreteArmTipComp;

  const isMobile = configHasMobileBase(config, armChain);
  const basePosM: Vec3 = isMobile && basePose2D ? [basePose2D.x, basePose2D.y, 0] : ZERO_VEC3;
  const baseRotMat: Mat3 = isMobile && basePose2D ? rotZ(basePose2D.theta) : IDENTITY_MAT3;

  // Compute live FK flange pose of the primary arm (in arm-local / base-local coordinates) once
  const armFlangeLocal: { readonly position: Vec3; readonly rotation: Mat3 } | null =
    armChain && armChain.joints.length > 0
      ? (() => {
          const frames = computeForwardKinematicsFrames(armChain, activeJoints ?? {});
          const tip = frames[frames.length - 1];
          if (!tip) return null;
          return {
            position: tip.position,
            rotation: tip.rotation,
          };
        })()
      : null;

  const resolvedMap = new Map<string, ResolvedComponentFrame>();
  // Tracks the world attachment pose + dynamic parent-relative pose exposed to children of each component
  const attachPoseMap = new Map<
    string,
    {
      readonly pos: Vec3;
      readonly rot: Mat3;
      readonly isArmTip: boolean;
      readonly isMobileBase: boolean;
      readonly localPosFromTip?: Vec3;
      readonly localRotFromTip?: Mat3;
      readonly localPosFromBase?: Vec3;
      readonly localRotFromBase?: Mat3;
    }
  >();

  function resolveOne(id: string, stack = new Set<string>()): ResolvedComponentFrame | null {
    const existing = resolvedMap.get(id);
    if (existing) return existing;
    const comp = compById.get(id);
    if (!comp || stack.has(id)) return null;
    stack.add(id);

    const visualKind = classifyFrameVisualKind(comp.model, comp.category);
    const frame: ComponentFrame | null = comp.frame ?? null;
    const isArticulatedRigPart =
      isArmComponent(comp) || discreteJointIdSet.has(comp.id) || wheelIdSet.has(comp.id);

    // Determine effective parent:
    // - Explicit `frame.parent` is ALWAYS authoritative!
    // - Legacy components without `frame` that use `bind_to.mount` attach to the primary arm if present.
    let parentId = frame?.parent?.trim() || "world";
    if (!frame && comp.bind_to?.mount && primaryArmComp && primaryArmComp.id !== comp.id) {
      parentId = primaryArmComp.id;
    }
    if (parentId !== "world" && !compById.has(parentId)) {
      parentId = "world";
    }

    const txMm = frame?.translation.x ?? 0;
    const tyMm = frame?.translation.y ?? 0;
    const tzMm = frame?.translation.z ?? 0;
    const localTransM: Vec3 = [mmToM(txMm), mmToM(tyMm), mmToM(tzMm)];
    const localRot: Mat3 = frame?.orientation?.value
      ? orientationVectorDegreesToMat3(frame.orientation.value)
      : IDENTITY_MAT3;

    let parentPos: Vec3 = ZERO_VEC3;
    let parentRot: Mat3 = IDENTITY_MAT3;
    let depth = 0;
    let attachedToArmTip = false;
    let attachedToMobileBase = false;
    let localOffsetFromArmTipM: Vec3 | undefined;
    let localRotationFromArmTip: Mat3 | undefined;
    let localOffsetFromBaseM: Vec3 | undefined;
    let localRotationFromBase: Mat3 | undefined;

    if (parentId !== "world") {
      const parentResolved = resolveOne(parentId, stack);
      const parentAttach = attachPoseMap.get(parentId);
      if (parentResolved && parentAttach) {
        parentPos = parentAttach.pos;
        parentRot = parentAttach.rot;
        depth = parentResolved.depth + 1;
        attachedToArmTip = parentAttach.isArmTip;
        attachedToMobileBase = parentAttach.isMobileBase;
        if (parentAttach.isArmTip) {
          const pTipPos = parentAttach.localPosFromTip ?? ZERO_VEC3;
          const pTipRot = parentAttach.localRotFromTip ?? IDENTITY_MAT3;
          localOffsetFromArmTipM = transformPoint(pTipRot, pTipPos, localTransM);
          localRotationFromArmTip = multiplyMat3(pTipRot, localRot);
        } else if (parentAttach.isMobileBase) {
          const pBasePos = parentAttach.localPosFromBase ?? ZERO_VEC3;
          const pBaseRot = parentAttach.localRotFromBase ?? IDENTITY_MAT3;
          localOffsetFromBaseM = transformPoint(pBaseRot, pBasePos, localTransM);
          localRotationFromBase = multiplyMat3(pBaseRot, localRot);
        }
      } else {
        parentId = "world";
      }
    }

    if (parentId === "world" && isMobile && isMobileChassisRootComponent(comp, discreteJointIdSet)) {
      attachedToMobileBase = true;
      parentPos = basePosM;
      parentRot = baseRotMat;
      localOffsetFromBaseM = localTransM;
      localRotationFromBase = localRot;
    }

    let worldPos = transformPoint(parentRot, parentPos, localTransM);
    let worldRot = multiplyMat3(parentRot, localRot);

    // If this is the discrete terminal arm joint, its live world pose IS the arm wrist flange!
    const isDiscreteTip = Boolean(discreteArmTipComp && comp.id === discreteArmTipComp.id);
    if (isDiscreteTip && armFlangeLocal) {
      worldPos = transformPoint(baseRotMat, basePosM, armFlangeLocal.position);
      worldRot = multiplyMat3(baseRotMat, armFlangeLocal.rotation);
    }

    const node: ResolvedComponentFrame = {
      id: comp.id,
      model: comp.model,
      category: comp.category,
      parentId,
      depth,
      visualKind,
      hasExplicitFrame: Boolean(frame),
      localTranslationMm: [txMm, tyMm, tzMm],
      worldPositionM: worldPos,
      worldRotation: worldRot,
      parentAttachmentPositionM: parentPos,
      attachedToArmTip,
      attachedToMobileBase,
      isArticulatedRigPart,
      ...(localOffsetFromArmTipM ? { localOffsetFromArmTipM } : {}),
      ...(localRotationFromArmTip ? { localRotationFromArmTip } : {}),
      ...(localOffsetFromBaseM ? { localOffsetFromBaseM } : {}),
      ...(localRotationFromBase ? { localRotationFromBase } : {}),
      geometryM: geometryMmToM(frame?.geometry),
    };
    resolvedMap.set(id, node);

    // Determine the attachment frame this component exposes to its own children:
    // - Integrated `sim.arm`: exposes moving wrist flange composed on top of its own base frame.
    // - Discrete terminal joint (`arm_wrist_yaw`): exposes moving wrist flange composed on mobile base (or world).
    if (isArmComponent(comp) && armFlangeLocal) {
      const flangeWorldPos = transformPoint(worldRot, worldPos, armFlangeLocal.position);
      const flangeWorldRot = multiplyMat3(worldRot, armFlangeLocal.rotation);
      attachPoseMap.set(id, {
        pos: flangeWorldPos,
        rot: flangeWorldRot,
        isArmTip: true,
        isMobileBase: attachedToMobileBase,
        localPosFromTip: ZERO_VEC3,
        localRotFromTip: IDENTITY_MAT3,
      });
    } else if (isDiscreteTip && armFlangeLocal) {
      attachPoseMap.set(id, {
        pos: worldPos,
        rot: worldRot,
        isArmTip: true,
        isMobileBase: attachedToMobileBase,
        localPosFromTip: ZERO_VEC3,
        localRotFromTip: IDENTITY_MAT3,
      });
    } else {
      attachPoseMap.set(id, {
        pos: worldPos,
        rot: worldRot,
        isArmTip: attachedToArmTip,
        isMobileBase: attachedToMobileBase,
        ...(localOffsetFromArmTipM ? { localPosFromTip: localOffsetFromArmTipM } : {}),
        ...(localRotationFromArmTip ? { localRotFromTip: localRotationFromArmTip } : {}),
        ...(localOffsetFromBaseM ? { localPosFromBase: localOffsetFromBaseM } : {}),
        ...(localRotationFromBase ? { localRotFromBase: localRotationFromBase } : {}),
      });
    }

    stack.delete(id);
    return node;
  }

  const orderedNodes: ResolvedComponentFrame[] = [];
  for (const comp of sceneComponents) {
    const resolved = resolveOne(comp.id);
    if (resolved) orderedNodes.push(resolved);
  }

  // Build nested World -> Parent -> Child tree
  const childrenByParent = new Map<string, ResolvedComponentFrame[]>();
  for (const node of orderedNodes) {
    const list = childrenByParent.get(node.parentId) ?? [];
    list.push(node);
    childrenByParent.set(node.parentId, list);
  }

  function buildBranch(node: ResolvedComponentFrame): FrameTreeBranch {
    const kids = childrenByParent.get(node.id) ?? [];
    return {
      id: node.id,
      label: node.id,
      model: node.model,
      visualKind: node.visualKind,
      parentId: node.parentId,
      localTranslationMm: node.localTranslationMm,
      attachedToArmTip: node.attachedToArmTip,
      hasGeometry: node.geometryM !== null,
      children: kids.map(buildBranch),
    };
  }

  const worldTree = (childrenByParent.get("world") ?? []).map(buildBranch);

  // Primary arm base transform in world coordinates (only for integrated `sim.arm` components;
  // discrete-joint chains already encode chassis/pedestal frame translations directly in joint 0).
  const integratedArmResolved = integratedArmComp
    ? resolvedMap.get(integratedArmComp.id) ?? null
    : null;
  const armBaseTransform = integratedArmResolved
    ? {
        componentId: integratedArmResolved.id,
        positionM: integratedArmResolved.worldPositionM,
        rotation: integratedArmResolved.worldRotation,
      }
    : null;

  // Convert static world-attached frame geometries into Motion Planner obstacles.
  // Exclude articulated robot links/wheels, arm-tip payloads, and mobile chassis components.
  const plannerObstacles: WorkspaceObstacle[] = [];
  for (const node of orderedNodes) {
    if (
      !node.geometryM ||
      node.attachedToArmTip ||
      node.attachedToMobileBase ||
      node.isArticulatedRigPart ||
      node.visualKind === "arm"
    ) {
      continue;
    }
    const g = node.geometryM;
    if (g.type === "box" && g.xM && g.yM && g.zM) {
      plannerObstacles.push({
        id: `frame-geom-${node.id}`,
        name: `${node.id} (Frame Box)`,
        shape: "box",
        position: node.worldPositionM,
        radiusM: Math.max(g.xM, g.yM, g.zM) * 0.5,
        sizeXyz: [g.xM, g.yM, g.zM],
      });
    } else if (g.type === "sphere" && g.rM) {
      plannerObstacles.push({
        id: `frame-geom-${node.id}`,
        name: `${node.id} (Frame Sphere)`,
        shape: "sphere",
        position: node.worldPositionM,
        radiusM: g.rM,
      });
    } else if (g.type === "capsule" && g.rM && g.lM) {
      plannerObstacles.push({
        id: `frame-geom-${node.id}`,
        name: `${node.id} (Frame Capsule)`,
        shape: "cylinder",
        position: node.worldPositionM,
        radiusM: g.rM,
        sizeXyz: [g.rM * 2, g.rM * 2, g.lM],
      });
    }
  }

  const explicitGripperNodes = orderedNodes.filter(
    (n) => n.visualKind === "gripper" && n.hasExplicitFrame,
  );
  const attachedGripperNode =
    orderedNodes.find((n) => n.visualKind === "gripper" && n.attachedToArmTip) ?? null;

  return {
    nodes: orderedNodes,
    nodeById: resolvedMap,
    worldTree,
    armBaseTransform,
    plannerObstacles,
    hasExplicitGripperFrame: explicitGripperNodes.length > 0,
    attachedGripperNode,
  };
}

export interface ControllableTargetFrame {
  readonly id: string;
  readonly label: string;
  readonly parentChain: readonly string[];
  /** Composed offset from the arm wrist flange (`tool0`) in millimeters. */
  readonly offsetFromFlangeMm: Vec3;
  /** Composed offset from the arm wrist flange (`tool0`) in meters. */
  readonly offsetFromFlangeM: Vec3;
  /** Bounding collision radius of attached `frame.geometry` volumes in meters (0 if none). */
  readonly attachedGeometryRadiusM: number;
  readonly isFlange: boolean;
}

function geometryBoundingRadiusM(geom: FrameGeometryMm | null | undefined): number {
  if (!geom) return 0;
  if (geom.type === "sphere" && geom.r !== undefined) return mmToM(geom.r);
  if (geom.type === "box" && geom.x !== undefined && geom.y !== undefined && geom.z !== undefined) {
    return mmToM(Math.max(geom.x, geom.y, geom.z) * 0.5);
  }
  if (geom.type === "capsule" && geom.r !== undefined && geom.l !== undefined) {
    return mmToM(Math.max(geom.r, geom.l * 0.5));
  }
  return 0;
}

function formatOffsetBadgeMm(offsetMm: Vec3): string {
  const parts: string[] = [];
  if (Math.abs(offsetMm[0]) > 0.5) parts.push(`x:${offsetMm[0] > 0 ? "+" : ""}${Math.round(offsetMm[0])}`);
  if (Math.abs(offsetMm[1]) > 0.5) parts.push(`y:${offsetMm[1] > 0 ? "+" : ""}${Math.round(offsetMm[1])}`);
  if (Math.abs(offsetMm[2]) > 0.5) parts.push(`z:${offsetMm[2] > 0 ? "+" : ""}${Math.round(offsetMm[2])}`);
  return parts.length > 0 ? `(${parts.join(", ")} mm)` : "(Flange)";
}

/**
 * Lists every frame in the arm tip chain that Motion Planning can target directly
 * (arm wrist flange `tool0` + every mounted descendant like `gripper-1` at `z=+196 mm`).
 */
export function listControllableTargetFrames(
  config: RobotConfig | null | undefined,
  chain?: KinematicChainSpec | null,
): readonly ControllableTargetFrame[] {
  const fallbackFlange: ControllableTargetFrame = {
    id: "tool0",
    label: "tool0 (Flange)",
    parentChain: ["tool0"],
    offsetFromFlangeMm: [0, 0, 0],
    offsetFromFlangeM: [0, 0, 0],
    attachedGeometryRadiusM: 0,
    isFlange: true,
  };
  if (!config || config.components.length === 0) return [fallbackFlange];

  const integratedArm = config.components.find(isArmComponent) ?? null;
  const discreteJoints = getDiscreteJointComponents(config);
  const discreteTip =
    !integratedArm && discreteJoints.length >= 2
      ? discreteJoints[discreteJoints.length - 1]!
      : null;
  const primaryArm = integratedArm ?? discreteTip;
  if (!primaryArm) {
    return [
      {
        ...fallbackFlange,
        label: chain?.gripper ? `${chain.gripper.id} · tool0 (Flange)` : "tool0 (Flange)",
      },
    ];
  }

  const armId = primaryArm.id;
  const compById = new Map(config.components.map((c) => [c.id, c]));

  const frames: ControllableTargetFrame[] = integratedArm
    ? [
        {
          id: armId,
          label: `${armId} (Flange)`,
          parentChain: [armId],
          offsetFromFlangeMm: [0, 0, 0],
          offsetFromFlangeM: [0, 0, 0],
          attachedGeometryRadiusM: 0,
          isFlange: true,
        },
      ]
    : [fallbackFlange];

  for (const comp of config.components) {
    if (comp.id === armId) continue;
    // Walk up explicit `frame.parent` chain to check attachment to `armId`
    const chainIds: string[] = [];
    let cur: string | undefined = comp.id;
    const visited = new Set<string>();
    let attached = false;
    while (cur && cur !== "world") {
      if (visited.has(cur)) break;
      visited.add(cur);
      chainIds.push(cur);
      if (cur === armId) {
        attached = true;
        break;
      }
      const node = compById.get(cur);
      if (!node?.frame) break;
      cur = node.frame.parent.trim();
    }
    if (!attached) continue;
    chainIds.reverse();

    // Compose SE(3) transforms from arm flange down to this descendant frame
    let posM: Vec3 = ZERO_VEC3;
    let rot: Mat3 = IDENTITY_MAT3;
    let maxGeomRadiusM = 0;
    for (let i = 1; i < chainIds.length; i += 1) {
      const stepComp = compById.get(chainIds[i]!);
      if (!stepComp?.frame) continue;
      const t = stepComp.frame.translation;
      const stepTransM: Vec3 = [mmToM(t.x), mmToM(t.y), mmToM(t.z)];
      const stepRot = stepComp.frame.orientation?.value
        ? orientationVectorDegreesToMat3(stepComp.frame.orientation.value)
        : IDENTITY_MAT3;
      posM = transformPoint(rot, posM, stepTransM);
      rot = multiplyMat3(rot, stepRot);
      maxGeomRadiusM = Math.max(maxGeomRadiusM, geometryBoundingRadiusM(stepComp.frame.geometry));
    }

    const offsetMm: Vec3 = [
      Number((posM[0] * 1000).toFixed(2)),
      Number((posM[1] * 1000).toFixed(2)),
      Number((posM[2] * 1000).toFixed(2)),
    ];
    frames.push({
      id: comp.id,
      label: `${comp.id} ${formatOffsetBadgeMm(offsetMm)}`,
      parentChain: chainIds,
      offsetFromFlangeMm: offsetMm,
      offsetFromFlangeM: [
        Number(posM[0].toFixed(6)),
        Number(posM[1].toFixed(6)),
        Number(posM[2].toFixed(6)),
      ],
      attachedGeometryRadiusM: maxGeomRadiusM,
      isFlange: false,
    });
  }

  return frames;
}

/**
 * Picks the deepest mounted end-effector frame (e.g. `gripper-1` when attached to `arm-1`),
 * otherwise returns the arm flange (`arm-1` / `tool0`).
 */
export function getDefaultTargetFrameId(
  frames: readonly ControllableTargetFrame[],
): string {
  if (frames.length === 0) return "tool0";
  let best = frames[0]!;
  for (const frame of frames) {
    if (frame.parentChain.length > best.parentChain.length) {
      best = frame;
    }
  }
  return best.id;
}

/**
 * Returns a frame-adjusted `KinematicChainSpec` whose FK, IK, and 50 Hz Trajectory Planner
 * solve directly for `targetFrameId` (including `gripper-1` `z=+196 mm` and arm base frame offset).
 */
export function applyTargetFrameToChain(
  baseChain: KinematicChainSpec,
  config: RobotConfig | null | undefined,
  targetFrameId?: string | null,
): {
  readonly chain: KinematicChainSpec;
  readonly targetFrame: ControllableTargetFrame;
} {
  const frames = listControllableTargetFrames(config, baseChain);
  const chosen =
    (targetFrameId ? frames.find((f) => f.id === targetFrameId) : undefined) ??
    frames[0]!;

  // Apply primary arm base world translation (if elevated/offset from world origin)
  const tree = resolveMachineFrameTree(config);
  const armBasePos = tree.armBaseTransform?.positionM ?? ZERO_VEC3;
  const hasArmBaseOffset =
    Math.abs(armBasePos[0]) > 1e-6 ||
    Math.abs(armBasePos[1]) > 1e-6 ||
    Math.abs(armBasePos[2]) > 1e-6;

  const adjustedJoints =
    hasArmBaseOffset && baseChain.joints.length > 0
      ? baseChain.joints.map((j, idx) =>
          idx === 0
            ? {
                ...j,
                originXyz: [
                  Number((j.originXyz[0] + armBasePos[0]).toFixed(6)),
                  Number((j.originXyz[1] + armBasePos[1]).toFixed(6)),
                  Number((j.originXyz[2] + armBasePos[2]).toFixed(6)),
                ] as const,
              }
            : j,
        )
      : baseChain.joints;

  const baseTool = baseChain.toolOffsetXyz ?? ZERO_VEC3;
  const composedToolOffset: Vec3 = [
    Number((baseTool[0] + chosen.offsetFromFlangeM[0]).toFixed(6)),
    Number((baseTool[1] + chosen.offsetFromFlangeM[1]).toFixed(6)),
    Number((baseTool[2] + chosen.offsetFromFlangeM[2]).toFixed(6)),
  ];

  const effectiveChain: KinematicChainSpec = {
    ...baseChain,
    joints: adjustedJoints,
    toolOffsetXyz: composedToolOffset,
  };

  return {
    chain: effectiveChain,
    targetFrame: chosen,
  };
}
