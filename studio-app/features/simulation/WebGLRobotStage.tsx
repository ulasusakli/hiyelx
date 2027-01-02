import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { LiveWorldObject } from "@hiyelx/api-client";
import {
  computeForwardKinematicsFrames,
  multiplyMat3,
  orientationVectorDegreesToMat3,
  solveFk,
  transformPoint,
  type JointPositions,
  type KinematicChainSpec,
  type MachineFrameTreeResult,
  type Mat3,
  type MotionTaskStep,
  type PlannedTrajectory,
  type Pose2D,
  type ResolvedComponentFrame,
  type Vec3,
} from "@hiyelx/kinematics-engine";
import type {
  EvaluatedConveyorState,
  EvaluatedWorkpieceState,
  SimObstacleSpec,
  SimZoneSpec,
} from "./sceneTypes.ts";
import {
  disposeCadMeshChildren,
  loadCadMeshObject,
  type LinkVisualMeshOverride,
  type StageMountFrameSpec,
} from "./meshLoader.ts";

export type { LinkVisualMeshOverride, StageMountFrameSpec };

export type StageCameraPreset = "iso" | "front" | "side" | "top";
export type TrajectoryColorMode = "risk" | "speed" | "action";

export interface StageContactVector {
  readonly bodyA: string;
  readonly bodyB: string;
  readonly positionXyz: readonly [number, number, number];
  readonly normalXyz: readonly [number, number, number];
  readonly normalForceN: number;
}

export interface CompanionLimbStageInput {
  readonly groupId: string;
  readonly chain: KinematicChainSpec;
  readonly joints: JointPositions;
  readonly gripperApertureM?: number;
}

export interface WebGLRobotStageProps {
  readonly ariaLabel: string;
  readonly chain: KinematicChainSpec;
  readonly maxReachM: number;
  readonly activeJoints: JointPositions;
  /** Companion limbs rendered simultaneously on multi-limb / bimanual robots (e.g. HIYELX Laocoon B8). */
  readonly companionLimbs?: readonly CompanionLimbStageInput[];
  /** Planar 2D mobile base pose for differential-drive AMR robots (e.g. HIYELX Nike R2). */
  readonly basePose2D?: Pose2D | null;
  readonly ghostJoints?: JointPositions | null;
  readonly showGhost?: boolean;
  readonly gripperApertureM: number;
  readonly cameraPreset: StageCameraPreset;
  /** Increment to explicitly re-apply the current cameraPreset (e.g. pressing R or re-clicking Iso). */
  readonly cameraResetTick?: number;
  readonly orbitYawOffsetDeg?: number;
  readonly safeStopped?: boolean;
  readonly colliding?: boolean;
  readonly showDome?: boolean;
  readonly showTrail?: boolean;
  /** Increment to clear the live GPU motion trail buffer (e.g. on Reset Scene). */
  readonly trailResetKey?: number;
  readonly showObstacles?: boolean;
  readonly showFrames?: boolean;
  readonly trajectoryColorMode?: TrajectoryColorMode;
  readonly conveyors?: readonly EvaluatedConveyorState[];
  readonly workpieces?: readonly EvaluatedWorkpieceState[];
  readonly obstacles?: readonly SimObstacleSpec[];
  readonly safetyMarginMm?: number;
  readonly zones?: readonly SimZoneSpec[];
  readonly dropZone?: readonly [number, number, number];
  readonly planned?: PlannedTrajectory | null;
  readonly steps?: readonly MotionTaskStep[];
  readonly selectedStepId?: string | null;
  readonly trailPoints?: readonly (readonly [number, number, number])[];
  readonly targetPos?: { readonly x: number; readonly y: number; readonly z: number } | null;
  readonly targetRpy?: { readonly roll: number; readonly pitch: number; readonly yaw: number } | null;
  readonly targetReachable?: boolean;
  readonly selectedWorkpieceId?: string | null;
  readonly collisionPoint?: readonly [number, number, number] | null;
  readonly contacts?: readonly StageContactVector[];
  readonly showContactForces?: boolean;
  /** Optional real 3D CAD visual meshes (`.stl`/`.glb`/`.gltf`) keyed by link or joint name. */
  readonly linkVisualMeshes?: Readonly<Record<string, LinkVisualMeshOverride>>;
  /** Optional named RobotDesign mount frames (e.g. `wrist_camera_mount`, `tool0`). */
  readonly mountFrames?: readonly StageMountFrameSpec[];
  /** Live resolved World -> Parent -> Child Frame Tree for modular components & geometries. */
  readonly frameTree?: MachineFrameTreeResult | null;
  /** Live dynamic 3D objects spawned or attached from Python (`machine.world`). */
  readonly liveWorldObjects?: readonly LiveWorldObject[];
  /** Optional component IDs toggled hidden from the World Frame Tree overlay. */
  readonly hiddenFrameIds?: ReadonlySet<string>;
  /** Optional component ID highlighted from the World Frame Tree overlay. */
  readonly selectedFrameId?: string | null;
  /** Capability-authenticated mesh fetcher for `/api/v1/library/mesh/...` URLs. */
  readonly fetchMeshBuffer?: (meshPath: string) => Promise<ArrayBuffer>;
  /** Visual stage backdrop & lighting theme. Defaults to `"dark"` (Operate stage). */
  readonly theme?: "dark" | "light";
  /** Removes default `min-h-[360px]` when embedded inside compact preview panels. */
  readonly compact?: boolean;
  /** Gentle turntable orbit around the robot (useful for selection & design previews). */
  readonly autoRotate?: boolean;
  /** Turntable angular velocity passed to Three.js `OrbitControls.autoRotateSpeed`. */
  readonly autoRotateSpeed?: number;
  /** Shows or hides the world-origin RGB coordinate triad (defaults to `true`). */
  readonly showWorldAxes?: boolean;
  /** Shows or hides the floor reach calibration ring (defaults to `true`). */
  readonly showReachRing?: boolean;
}

function mat3ToThreeQuaternion(r: Mat3): THREE.Quaternion {
  const m = new THREE.Matrix4().set(
    r[0][0],
    r[0][1],
    r[0][2],
    0,
    r[1][0],
    r[1][1],
    r[1][2],
    0,
    r[2][0],
    r[2][1],
    r[2][2],
    0,
    0,
    0,
    0,
    1,
  );
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/** Converts Z-up robotics coordinates [x, y, z] to Y-up Three.js world coordinates. */
function toThree(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

/** Converts Z-up robotics unit quaternion [w, x, y, z] to Y-up Three.js Quaternion. */
function toThreeQuaternion(quatWxyz: readonly [number, number, number, number]): THREE.Quaternion {
  return new THREE.Quaternion(quatWxyz[1], quatWxyz[3], -quatWxyz[2], quatWxyz[0]).normalize();
}

function createBeltCanvasTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#182230";
    ctx.fillRect(0, 0, 256, 128);
    // Matte polyurethane conveyor grip cleats
    ctx.fillStyle = "#273549";
    for (let x = 0; x < 256; x += 24) {
      ctx.fillRect(x, 0, 6, 128);
    }
    // Edge wear guides
    ctx.fillStyle = "#334155";
    ctx.fillRect(0, 0, 256, 6);
    ctx.fillRect(0, 122, 256, 6);
    // HIYELX directional chevrons
    ctx.strokeStyle = "#38bdf8";
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    for (let x = 20; x < 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x - 7, 46);
      ctx.lineTo(x + 7, 64);
      ctx.lineTo(x - 7, 82);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function orientObjectAlongVector(
  obj: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  if (len < 1e-5) {
    obj.visible = false;
    return;
  }
  obj.visible = true;
  obj.position.copy(start).addScaledVector(dir, 0.5);
  obj.scale.set(1, len, 1);
  obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
}

/** Builds a crisp RGB right-handed coordinate triad in local Z-up robotics coordinates. */
function buildFrameTriad(length = 0.055, radius = 0.0018): THREE.Group {
  const g = new THREE.Group();
  const cylGeo = new THREE.CylinderGeometry(radius, radius, length, 8);
  const coneGeo = new THREE.ConeGeometry(radius * 2.4, length * 0.24, 10);

  const axes: readonly {
    readonly color: string;
    readonly dir: THREE.Vector3;
  }[] = [
    { color: "#ef4444", dir: new THREE.Vector3(1, 0, 0) }, // +X Red
    { color: "#10b981", dir: new THREE.Vector3(0, 1, 0) }, // +Y Green
    { color: "#2563eb", dir: new THREE.Vector3(0, 0, 1) }, // +Z Blue
  ];

  const up = new THREE.Vector3(0, 1, 0);
  for (const ax of axes) {
    const mat = new THREE.MeshBasicMaterial({ color: ax.color });
    const q = new THREE.Quaternion().setFromUnitVectors(up, ax.dir);

    const shaft = new THREE.Mesh(cylGeo, mat);
    shaft.quaternion.copy(q);
    shaft.position.copy(ax.dir).multiplyScalar(length * 0.5);
    g.add(shaft);

    const tip = new THREE.Mesh(coneGeo, mat);
    tip.quaternion.copy(q);
    tip.position.copy(ax.dir).multiplyScalar(length + length * 0.12);
    g.add(tip);
  }
  return g;
}

interface JointRigNode {
  readonly name: string;
  readonly childLink: string;
  readonly spinGroup: THREE.Group;
  readonly axisUnit: THREE.Vector3;
  readonly accentMeshes: THREE.Mesh[];
  readonly shellMeshes: THREE.Mesh[];
  readonly tfGroup: THREE.Group;
  readonly parametricLinkGroup: THREE.Group | null;
  readonly customMeshHost: THREE.Group;
  readonly mountHost: THREE.Group;
}

interface BuiltRobotRig {
  readonly signature: string;
  readonly baseLink: string;
  readonly archetype: "arm" | "bimanual" | "amr_diff" | "mobile_manipulator" | "gimbal";
  readonly root: THREE.Group;
  readonly baseMeshHost: THREE.Group;
  readonly baseMountHost: THREE.Group;
  readonly toolGroup: THREE.Group;
  readonly toolMeshHost: THREE.Group;
  readonly toolMountHost: THREE.Group;
  readonly joints: readonly JointRigNode[];
  readonly toolTfGroup: THREE.Group;
  readonly jawLeft: THREE.Group | null;
  readonly jawRight: THREE.Group | null;
  readonly accentMeshes: readonly THREE.Mesh[];
  readonly shellMeshes: readonly THREE.Mesh[];
}

interface RobotMaterialPalette {
  readonly ceramicShell: THREE.MeshPhysicalMaterial;
  readonly ceramicAlert: THREE.MeshPhysicalMaterial;
  readonly darkGraphite: THREE.MeshPhysicalMaterial;
  readonly brushedTitanium: THREE.MeshStandardMaterial;
  readonly accentCobalt: THREE.MeshStandardMaterial;
  readonly accentAlert: THREE.MeshStandardMaterial;
  readonly rubberPad: THREE.MeshStandardMaterial;
  readonly cameraGlass: THREE.MeshPhysicalMaterial;
  readonly statusLedGreen: THREE.MeshBasicMaterial;
}

function resolveRigArchetype(
  chain: KinematicChainSpec,
): "arm" | "bimanual" | "amr_diff" | "mobile_manipulator" | "gimbal" {
  if (chain.archetype) return chain.archetype;
  if (chain.mobileBase && chain.joints.length >= 4) return "mobile_manipulator";
  if (chain.mobileBase) return "amr_diff";
  const firstY = Math.abs(chain.joints[0]?.originXyz[1] ?? 0);
  if (firstY >= 0.08 || chain.baseLink === "torso_link") return "bimanual";
  if (!chain.gripper && chain.joints.length === 2) return "gimbal";
  return "arm";
}

function buildDiffDriveRoverRig(
  chain: KinematicChainSpec,
  mats: RobotMaterialPalette,
): BuiltRobotRig {
  const root = new THREE.Group();
  root.name = `hiyelx-amr-rig-${chain.id}`;

  const baseMeshHost = new THREE.Group();
  baseMeshHost.name = `custom_mesh_${chain.baseLink}`;
  root.add(baseMeshHost);

  const baseMountHost = new THREE.Group();
  baseMountHost.name = `mounts_${chain.baseLink}`;
  root.add(baseMountHost);

  const accentMeshes: THREE.Mesh[] = [];
  const shellMeshes: THREE.Mesh[] = [];
  const jointNodes: JointRigNode[] = [];

  const mb = chain.mobileBase;
  const wheelR = mb?.wheelRadiusM ?? 0.085;
  const trackW = mb?.trackWidthM ?? 0.412;
  const bodyL = mb?.chassisLengthM ?? 0.48;
  const bodyW = mb?.chassisWidthM ?? 0.34;
  const bodyH = 0.135;
  const groundZ = 0.04;
  const wheelW = Math.max(0.036, wheelR * 0.62);

  // Lower anodized armor chassis & battery bay
  const lowerDeck = new THREE.Mesh(
    new RoundedBoxGeometry(bodyL, bodyW, bodyH * 0.62, 4, 0.014),
    mats.darkGraphite,
  );
  lowerDeck.position.set(0, 0, groundZ + bodyH * 0.34);
  lowerDeck.castShadow = true;
  lowerDeck.receiveShadow = true;
  root.add(lowerDeck);

  // Sculpted HIYELX anodized titanium-white upper utility deck
  const upperDeck = new THREE.Mesh(
    new RoundedBoxGeometry(bodyL * 0.92, bodyW * 0.92, bodyH * 0.32, 4, 0.01),
    mats.ceramicShell,
  );
  upperDeck.position.set(0, 0, groundZ + bodyH * 0.84);
  upperDeck.castShadow = true;
  upperDeck.receiveShadow = true;
  root.add(upperDeck);
  shellMeshes.push(upperDeck);

  // Top machined payload mounting rails (left + right)
  for (const ry of [-bodyW * 0.34, bodyW * 0.34] as const) {
    const rail = new THREE.Mesh(
      new RoundedBoxGeometry(bodyL * 0.72, 0.018, 0.01, 2, 0.002),
      mats.brushedTitanium,
    );
    rail.position.set(-0.02, ry, groundZ + bodyH + 0.006);
    root.add(rail);
  }

  // Bilateral emerald status LED strips along armor flanks
  for (const sy of [-bodyW * 0.502, bodyW * 0.502] as const) {
    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(bodyL * 0.28, 0.004, 0.008),
      mats.statusLedGreen,
    );
    ledStrip.position.set(bodyL * 0.14, sy, groundZ + bodyH * 0.44);
    root.add(ledStrip);
  }

  // Forward direction cyan-cobalt chevron accent bar (+X nose)
  const noseBar = new THREE.Mesh(
    new RoundedBoxGeometry(0.018, bodyW * 0.64, 0.014, 2, 0.003),
    mats.accentCobalt,
  );
  noseBar.position.set(bodyL * 0.48, 0, groundZ + bodyH * 0.54);
  root.add(noseBar);
  accentMeshes.push(noseBar);

  // Rear omni caster wheel touching z = 0
  const casterYoke = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.028, 18),
    mats.brushedTitanium,
  );
  casterYoke.rotation.x = Math.PI / 2;
  casterYoke.position.set(-bodyL * 0.37, 0, 0.044);
  root.add(casterYoke);

  const casterBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 20, 16),
    mats.rubberPad,
  );
  casterBall.position.set(-bodyL * 0.37, 0, 0.036);
  casterBall.castShadow = true;
  root.add(casterBall);

  // Elevated 360° LiDAR mast + scanning turret (HIYELX Lagari R2)
  const lidarZ = groundZ + bodyH;
  const lidarStalk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.036, 0.044, 24),
    mats.brushedTitanium,
  );
  lidarStalk.rotation.x = Math.PI / 2;
  lidarStalk.position.set(0.06, 0, lidarZ + 0.022);
  lidarStalk.castShadow = true;
  root.add(lidarStalk);

  const lidarBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.044, 0.028, 28),
    mats.darkGraphite,
  );
  lidarBase.rotation.x = Math.PI / 2;
  lidarBase.position.set(0.06, 0, lidarZ + 0.056);
  lidarBase.castShadow = true;
  root.add(lidarBase);

  const lidarRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.043, 0.004, 12, 32),
    mats.accentCobalt,
  );
  lidarRing.position.set(0.06, 0, lidarZ + 0.07);
  root.add(lidarRing);
  accentMeshes.push(lidarRing);

  const lidarCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.04, 0.016, 24),
    mats.ceramicShell,
  );
  lidarCap.rotation.x = Math.PI / 2;
  lidarCap.position.set(0.06, 0, lidarZ + 0.08);
  lidarCap.castShadow = true;
  root.add(lidarCap);
  shellMeshes.push(lidarCap);

  // Front RGB-D stereo vision bar (+X)
  const frontCam = new THREE.Mesh(
    new RoundedBoxGeometry(0.032, 0.112, 0.03, 3, 0.005),
    mats.darkGraphite,
  );
  frontCam.position.set(bodyL * 0.45, 0, lidarZ - 0.008);
  frontCam.castShadow = true;
  root.add(frontCam);

  for (const ly of [-0.03, 0.03] as const) {
    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.006, 16),
      mats.cameraGlass,
    );
    lens.rotation.z = Math.PI / 2;
    lens.position.set(bodyL * 0.45 + 0.016, ly, lidarZ - 0.008);
    root.add(lens);
  }

  // Two motorized differential-drive traction wheels driven LIVE by wheel joint angles!
  for (let i = 0; i < chain.joints.length; i += 1) {
    const spec = chain.joints[i]!;
    const ySign = spec.name.toLowerCase().includes("right") ? -1 : 1;
    const mountGroup = new THREE.Group();
    mountGroup.name = `mount_${spec.name}`;
    const wx = spec.originXyz[0] || 0.04;
    const wy = Math.abs(spec.originXyz[1]) > 0.04 ? spec.originXyz[1] : ySign * (trackW * 0.5);
    const wz = Math.abs(spec.originXyz[2]) > 0.01 ? spec.originXyz[2] : wheelR;
    mountGroup.position.set(wx, wy, wz);
    root.add(mountGroup);

    // Axle hub shaft connecting chassis cleanly to wheel center
    const axle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.046, 18),
      mats.brushedTitanium,
    );
    axle.position.set(0, -ySign * 0.022, 0);
    mountGroup.add(axle);

    const spinGroup = new THREE.Group();
    spinGroup.name = `spin_${spec.name}`;
    mountGroup.add(spinGroup);

    // Heavy-duty vulcanized rubber tire drum
    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 36),
      mats.rubberPad,
    );
    tire.castShadow = true;
    tire.receiveShadow = true;
    spinGroup.add(tire);

    // Machined titanium wheel rim
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, wheelW + 0.004, 24),
      mats.brushedTitanium,
    );
    spinGroup.add(rim);

    // Rotating cyan-cobalt spoke bar so wheel rotation is unmistakable in 3D!
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(wheelR * 1.12, wheelW + 0.007, 0.01),
      mats.accentCobalt,
    );
    spinGroup.add(spoke);
    accentMeshes.push(spoke);

    const customMeshHost = new THREE.Group();
    customMeshHost.name = `custom_mesh_${spec.childLink}`;
    spinGroup.add(customMeshHost);

    const mountHost = new THREE.Group();
    mountHost.name = `mounts_${spec.childLink}`;
    spinGroup.add(mountHost);

    const tfGroup = buildFrameTriad(0.052, 0.0017);
    tfGroup.visible = false;
    spinGroup.add(tfGroup);

    jointNodes.push({
      name: spec.name,
      childLink: spec.childLink,
      spinGroup,
      axisUnit: new THREE.Vector3(0, 1, 0),
      accentMeshes: [spoke],
      shellMeshes: [],
      tfGroup,
      parametricLinkGroup: null,
      customMeshHost,
      mountHost,
    });
  }

  const toolOffset = chain.toolOffsetXyz ?? ([0.16, 0, 0.14] as const);
  const toolGroup = new THREE.Group();
  toolGroup.name = "tool0_frame";
  toolGroup.position.set(toolOffset[0], toolOffset[1], toolOffset[2]);
  root.add(toolGroup);

  const toolMeshHost = new THREE.Group();
  toolMeshHost.name = "custom_mesh_tool0";
  toolGroup.add(toolMeshHost);

  const toolMountHost = new THREE.Group();
  toolMountHost.name = "mounts_tool0";
  toolGroup.add(toolMountHost);

  const toolTfGroup = buildFrameTriad(0.072, 0.0021);
  toolTfGroup.visible = false;
  toolGroup.add(toolTfGroup);

  return {
    signature: JSON.stringify({
      id: chain.id,
      archetype: "amr_diff",
      joints: chain.joints.map((j) => [j.name, j.originXyz, j.axisXyz]),
    }),
    baseLink: chain.baseLink,
    archetype: "amr_diff",
    root,
    baseMeshHost,
    baseMountHost,
    toolGroup,
    toolMeshHost,
    toolMountHost,
    joints: jointNodes,
    toolTfGroup,
    jawLeft: null,
    jawRight: null,
    accentMeshes,
    shellMeshes,
  };
}

/**
 * Constructs a true URDF-style SE(3) hierarchical Three.js robot assembly in native
 * Z-up robotics coordinates. Dispatches cleanly by robot archetype:
 *   - amr_diff  : HIYELX Nike R2 differential-drive wheeled rover
 *   - bimanual  : HIYELX Laocoon B8 torso + head visor + flush dual-arm mount (zero gap)
 *   - gimbal    : HIYELX Apollo G2 U-yoke + forward +X optical camera & FOV cone
 *   - arm       : HIYELX Discobolus A6 / Kouros S5 / custom articulated manipulators
 */
function buildIndustrialRobotRig(
  chain: KinematicChainSpec,
  mats: RobotMaterialPalette,
  options?: { readonly skipBase?: boolean; readonly deferGripperToFrameTree?: boolean },
): BuiltRobotRig {
  const archetype = resolveRigArchetype(chain);
  if (archetype === "amr_diff") {
    return buildDiffDriveRoverRig(chain, mats);
  }

  const root = new THREE.Group();
  root.name = `hiyelx-rig-${chain.id}`;

  const baseMeshHost = new THREE.Group();
  baseMeshHost.name = `custom_mesh_${chain.baseLink}`;
  root.add(baseMeshHost);

  const baseMountHost = new THREE.Group();
  baseMountHost.name = `mounts_${chain.baseLink}`;
  root.add(baseMountHost);

  const accentMeshes: THREE.Mesh[] = [];
  const shellMeshes: THREE.Mesh[] = [];
  const jointNodes: JointRigNode[] = [];
  const upY = new THREE.Vector3(0, 1, 0);
  const isOpticalGimbal = archetype === "gimbal";
  const isBimanual = archetype === "bimanual";
  const isMobileManipulator = archetype === "mobile_manipulator";
  const skipBase = Boolean(options?.skipBase);

  // 1. Machined Base Pedestal, Mobile Manipulator AMR Chassis, or Bimanual Torso Column bolted to floor (z = 0)
  const firstOrigin = chain.joints[0]?.originXyz ?? ([0, 0, 0.12] as const);
  const pedestalH = Math.max(0.04, firstOrigin[2]);
  const baseScale = isOpticalGimbal ? 0.72 : 1.0;

  if (!skipBase && isMobileManipulator) {
    // HIYELX Hera M6 — Industrial AMR Base Chassis + 360° Safety LiDAR + Manipulator Pedestal
    const mb = chain.mobileBase;
    const bodyL = mb?.chassisLengthM ?? 0.58;
    const bodyW = mb?.chassisWidthM ?? 0.42;
    const wheelR = mb?.wheelRadiusM ?? 0.095;
    const trackW = mb?.trackWidthM ?? 0.49;
    const wheelW = 0.056;
    const armX = firstOrigin[0];
    const armY = firstOrigin[1];
    const deckTopZ = 0.19;

    // Lower armored chassis hull (bottom clearance 0.04m -> top 0.16m)
    const armorHull = new THREE.Mesh(
      new RoundedBoxGeometry(bodyL, bodyW, 0.12, 4, 0.016),
      mats.darkGraphite,
    );
    armorHull.position.set(0, 0, 0.10);
    armorHull.castShadow = true;
    armorHull.receiveShadow = true;
    root.add(armorHull);

    // Top anodized utility plate
    const deckPlate = new THREE.Mesh(
      new RoundedBoxGeometry(bodyL * 0.94, bodyW * 0.92, 0.032, 4, 0.01),
      mats.ceramicShell,
    );
    deckPlate.position.set(0, 0, deckTopZ - 0.016);
    deckPlate.castShadow = true;
    deckPlate.receiveShadow = true;
    root.add(deckPlate);
    shellMeshes.push(deckPlate);

    // Emerald side status light bars + front cobalt nose strip
    for (const sy of [-bodyW * 0.502, bodyW * 0.502] as const) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(bodyL * 0.34, 0.005, 0.01),
        mats.statusLedGreen,
      );
      strip.position.set(0.04, sy, 0.115);
      root.add(strip);
    }
    const noseStrip = new THREE.Mesh(
      new RoundedBoxGeometry(0.018, bodyW * 0.62, 0.014, 2, 0.003),
      mats.accentCobalt,
    );
    noseStrip.position.set(bodyL * 0.485, 0, 0.115);
    root.add(noseStrip);
    accentMeshes.push(noseStrip);

    // Dual heavy-duty traction wheels at y = ±trackW/2, z = wheelR
    for (const ySign of [-1, 1] as const) {
      const wGroup = new THREE.Group();
      wGroup.position.set(0.04, ySign * (trackW * 0.5), wheelR);
      root.add(wGroup);

      const axle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.056, 18),
        mats.brushedTitanium,
      );
      axle.position.set(0, -ySign * 0.028, 0);
      wGroup.add(axle);

      const tire = new THREE.Mesh(
        new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 36),
        mats.rubberPad,
      );
      tire.castShadow = true;
      tire.receiveShadow = true;
      wGroup.add(tire);

      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(wheelR * 0.6, wheelR * 0.6, wheelW + 0.005, 24),
        mats.brushedTitanium,
      );
      wGroup.add(rim);

      const spoke = new THREE.Mesh(
        new THREE.BoxGeometry(wheelR * 1.1, wheelW + 0.008, 0.011),
        mats.accentCobalt,
      );
      wGroup.add(spoke);
      accentMeshes.push(spoke);
    }

    // Rear stabilizer caster touching z = 0
    const caster = new THREE.Mesh(new THREE.SphereGeometry(0.038, 18, 14), mats.rubberPad);
    caster.position.set(-bodyL * 0.38, 0, 0.038);
    caster.castShadow = true;
    root.add(caster);

    // Front 360° Safety LiDAR turret (x = 0.24, z = 0.22)
    const lidarBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.042, 0.034, 24),
      mats.darkGraphite,
    );
    lidarBase.rotation.x = Math.PI / 2;
    lidarBase.position.set(0.24, 0, deckTopZ + 0.017);
    lidarBase.castShadow = true;
    root.add(lidarBase);

    const lidarRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.039, 0.0038, 12, 32),
      mats.accentCobalt,
    );
    lidarRing.position.set(0.24, 0, deckTopZ + 0.034);
    root.add(lidarRing);
    accentMeshes.push(lidarRing);

    // Front navigation RGB-D stereo pod
    const navCam = new THREE.Mesh(
      new RoundedBoxGeometry(0.026, 0.104, 0.028, 3, 0.004),
      mats.darkGraphite,
    );
    navCam.position.set(bodyL * 0.49, 0, 0.145);
    root.add(navCam);
    for (const ly of [-0.026, 0.026] as const) {
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.007, 0.007, 0.006, 16),
        mats.cameraGlass,
      );
      lens.rotation.z = Math.PI / 2;
      lens.position.set(bodyL * 0.49 + 0.014, ly, 0.145);
      root.add(lens);
    }

    // CNC-machined circular arm pedestal bridging deckTopZ (0.19) seamlessly to arm_joint_1 (0.27)
    const riserH = Math.max(0.04, firstOrigin[2] - deckTopZ);
    const armPedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.072, 0.084, riserH, 32),
      mats.darkGraphite,
    );
    armPedestal.rotation.x = Math.PI / 2;
    armPedestal.position.set(armX, armY, deckTopZ + riserH * 0.5);
    armPedestal.castShadow = true;
    armPedestal.receiveShadow = true;
    root.add(armPedestal);

    const pedestalHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.073, 0.0038, 14, 36),
      mats.accentCobalt,
    );
    pedestalHalo.position.set(armX, armY, firstOrigin[2] - 0.008);
    root.add(pedestalHalo);
    accentMeshes.push(pedestalHalo);
  } else if (!skipBase && isBimanual) {
    // HIYELX Laocoon B8 — Sculpted Torso Pedestal & Stereo Head Visor
    // Exact 0 mm flush mount with shoulder_yaw origins at (0.02, ±0.12, 0.37)
    const footPlate = new THREE.Mesh(
      new RoundedBoxGeometry(0.24, 0.32, 0.028, 4, 0.008),
      mats.darkGraphite,
    );
    footPlate.position.set(0, 0, 0.014);
    footPlate.castShadow = true;
    footPlate.receiveShadow = true;
    root.add(footPlate);

    const torsoW = Math.max(0.22, Math.abs(firstOrigin[1]) * 2);
    const torsoH = Math.max(0.34, firstOrigin[2] + 0.02);
    const torsoColumn = new THREE.Mesh(
      new RoundedBoxGeometry(0.14, torsoW, torsoH, 4, 0.016),
      mats.ceramicShell,
    );
    torsoColumn.position.set(0, 0, 0.028 + torsoH * 0.5);
    torsoColumn.castShadow = true;
    torsoColumn.receiveShadow = true;
    root.add(torsoColumn);
    shellMeshes.push(torsoColumn);

    // Front chest graphite inlay & HIYELX cobalt chevron
    const chestPlate = new THREE.Mesh(
      new RoundedBoxGeometry(0.014, torsoW * 0.62, torsoH * 0.56, 3, 0.004),
      mats.darkGraphite,
    );
    chestPlate.position.set(0.068, 0, 0.028 + torsoH * 0.58);
    root.add(chestPlate);

    const chestStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.006, torsoW * 0.42, 0.012),
      mats.accentCobalt,
    );
    chestStripe.position.set(0.075, 0, 0.028 + torsoH * 0.76);
    root.add(chestStripe);
    accentMeshes.push(chestStripe);

    // Flush bilateral shoulder bearing collars bridging torso wall directly to shoulder_yaw
    for (const sSign of [-1, 1] as const) {
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.038, 0.024, 24),
        mats.brushedTitanium,
      );
      collar.position.set(firstOrigin[0], sSign * (torsoW * 0.5), firstOrigin[2]);
      collar.castShadow = true;
      root.add(collar);
    }

    // Neck stalk & stereo head RGB-D perception visor
    const headBaseZ = 0.028 + torsoH;
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.026, 0.034, 20),
      mats.brushedTitanium,
    );
    neck.rotation.x = Math.PI / 2;
    neck.position.set(0.01, 0, headBaseZ + 0.017);
    root.add(neck);

    const headPod = new THREE.Mesh(
      new RoundedBoxGeometry(0.088, 0.132, 0.056, 4, 0.012),
      mats.darkGraphite,
    );
    headPod.position.set(0.025, 0, headBaseZ + 0.052);
    headPod.castShadow = true;
    root.add(headPod);

    const visorGlass = new THREE.Mesh(
      new RoundedBoxGeometry(0.012, 0.098, 0.024, 2, 0.004),
      mats.cameraGlass,
    );
    visorGlass.position.set(0.068, 0, headBaseZ + 0.054);
    root.add(visorGlass);
  } else if (!skipBase) {
    const anchorFlange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.094 * baseScale, 0.104 * baseScale, 0.018, 36),
      mats.darkGraphite,
    );
    anchorFlange.rotation.x = Math.PI / 2;
    anchorFlange.position.z = 0.009;
    anchorFlange.castShadow = true;
    anchorFlange.receiveShadow = true;
    root.add(anchorFlange);

    // Stainless M8 socket-head anchor bolts around base flange
    const boltGeo = new THREE.CylinderGeometry(0.0042 * baseScale, 0.0042 * baseScale, 0.007, 6);
    for (let b = 0; b < 8; b += 1) {
      const theta = (b / 8) * Math.PI * 2;
      const bolt = new THREE.Mesh(boltGeo, mats.brushedTitanium);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(
        Math.cos(theta) * 0.082 * baseScale,
        Math.sin(theta) * 0.082 * baseScale,
        0.02,
      );
      root.add(bolt);
    }

    // Rear power / umbilical junction box (arm pedestals only)
    if (!isOpticalGimbal) {
      const junctionBox = new THREE.Mesh(
        new RoundedBoxGeometry(0.046, 0.056, 0.042, 3, 0.006),
        mats.darkGraphite,
      );
      junctionBox.position.set(-0.072, 0, 0.036);
      junctionBox.castShadow = true;
      root.add(junctionBox);
    }

    // Ceramic-white pedestal riser column
    const riserH = Math.max(0.025, pedestalH - 0.022);
    const baseRiser = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056 * baseScale, 0.068 * baseScale, riserH, 32),
      mats.ceramicShell,
    );
    baseRiser.rotation.x = Math.PI / 2;
    baseRiser.position.z = 0.018 + riserH * 0.5;
    baseRiser.castShadow = true;
    baseRiser.receiveShadow = true;
    root.add(baseRiser);
    shellMeshes.push(baseRiser);

    // Signature HIYELX Cobalt status bezel ring on pedestal collar
    const baseHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.058 * baseScale, 0.0036, 14, 36),
      mats.accentCobalt,
    );
    baseHalo.position.z = Math.max(0.028, pedestalH - 0.012);
    root.add(baseHalo);
    accentMeshes.push(baseHalo);
  }

  // 2. Recursively assemble parent -> mount(originXyz, originRpy) -> spin(axis, q) -> link -> child
  let parentGroup: THREE.Group = root;
  const dof = chain.joints.length;

  for (let i = 0; i < dof; i += 1) {
    const spec = chain.joints[i]!;
    const mountGroup = new THREE.Group();
    mountGroup.name = `mount_${spec.name}`;
    mountGroup.position.set(spec.originXyz[0], spec.originXyz[1], spec.originXyz[2]);
    // URDF fixed-axis RPY = intrinsic ZYX Euler
    mountGroup.rotation.set(spec.originRpy[0], spec.originRpy[1], spec.originRpy[2], "ZYX");
    parentGroup.add(mountGroup);

    const axisUnit = new THREE.Vector3(
      spec.axisXyz[0],
      spec.axisXyz[1],
      spec.axisXyz[2],
    ).normalize();
    if (axisUnit.lengthSq() < 1e-6) axisUnit.set(0, 0, 1);

    const alignAxisQ = new THREE.Quaternion().setFromUnitVectors(upY, axisUnit);
    const radiusScale = Math.max(0.55, (isBimanual ? 0.74 : 1.0) - i * 0.085);
    const jr = 0.042 * radiusScale;
    const jLen = jr * 1.65;

    // Fixed stator ring on mountGroup (does NOT spin, shows stationary reference tick)
    const statorHousing = new THREE.Group();
    statorHousing.quaternion.copy(alignAxisQ);
    const statorCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(jr * 1.04, jr * 1.04, jLen * 0.34, 28),
      mats.darkGraphite,
    );
    statorCollar.position.y = -jLen * 0.24;
    statorCollar.castShadow = true;
    statorHousing.add(statorCollar);
    mountGroup.add(statorHousing);

    // Rotating joint group driven LIVE by setFromAxisAngle(axisUnit, q)
    const spinGroup = new THREE.Group();
    spinGroup.name = `spin_${spec.name}`;
    mountGroup.add(spinGroup);

    const jAccentMeshes: THREE.Mesh[] = [];
    const jShellMeshes: THREE.Mesh[] = [];

    // Axis-aligned Harmonic Drive Actuator Drum inside spinGroup
    const rotorAssembly = new THREE.Group();
    rotorAssembly.quaternion.copy(alignAxisQ);

    const rotorDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(jr, jr, jLen * 0.72, 30),
      mats.ceramicShell,
    );
    rotorDrum.position.y = jLen * 0.08;
    rotorDrum.castShadow = true;
    rotorDrum.receiveShadow = true;
    rotorAssembly.add(rotorDrum);
    jShellMeshes.push(rotorDrum);
    shellMeshes.push(rotorDrum);

    // Brushed titanium harmonic drive end-cap + dark bearing core
    const endCapTop = new THREE.Mesh(
      new THREE.CylinderGeometry(jr * 0.78, jr * 0.84, jLen * 0.14, 26),
      mats.brushedTitanium,
    );
    endCapTop.position.y = jLen * 0.48;
    endCapTop.castShadow = true;
    rotorAssembly.add(endCapTop);

    const endCapBot = new THREE.Mesh(
      new THREE.CylinderGeometry(jr * 0.76, jr * 0.76, jLen * 0.12, 24),
      mats.darkGraphite,
    );
    endCapBot.position.y = -jLen * 0.44;
    rotorAssembly.add(endCapBot);

    // Signature HIYELX Cobalt anodized bearing accent ring
    const accentRing = new THREE.Mesh(
      new THREE.TorusGeometry(jr * 0.99, Math.max(0.0022, jr * 0.08), 12, 32),
      mats.accentCobalt,
    );
    accentRing.rotation.x = Math.PI / 2;
    accentRing.position.y = jLen * 0.36;
    rotorAssembly.add(accentRing);
    jAccentMeshes.push(accentRing);
    accentMeshes.push(accentRing);

    // Rotating visual angle index tick bar (makes coaxial roll joints J4/J6 unmistakably visible!)
    const indexTick = new THREE.Mesh(
      new THREE.BoxGeometry(jr * 0.24, jLen * 0.46, jr * 0.24),
      mats.accentCobalt,
    );
    indexTick.position.set(jr * 0.92, jLen * 0.12, 0);
    rotorAssembly.add(indexTick);
    jAccentMeshes.push(indexTick);
    accentMeshes.push(indexTick);

    spinGroup.add(rotorAssembly);

    // Sculpted Structural Link Housing spanning from (0,0,0) to next joint (or tool0)
    const nextOrigin =
      i < dof - 1
        ? chain.joints[i + 1]!.originXyz
        : (chain.toolOffsetXyz ?? ([0, 0, 0.065] as const));
    const nextVec = new THREE.Vector3(nextOrigin[0], nextOrigin[1], nextOrigin[2]);
    const spanLen = nextVec.length();
    let parametricLinkGroup: THREE.Group | null = null;

    if (isOpticalGimbal && i === 0 && spanLen > 0.01) {
      // Dedicated CNC Aluminum U-Yoke Fork for HIYELX Apollo G2 (Pan -> Tilt)
      const yokeWidth = 0.098;
      const yokeBase = new THREE.Mesh(
        new RoundedBoxGeometry(0.036, yokeWidth, 0.014, 3, 0.0035),
        mats.ceramicShell,
      );
      yokeBase.position.set(0, 0, 0.01);
      yokeBase.castShadow = true;
      spinGroup.add(yokeBase);
      jShellMeshes.push(yokeBase);
      shellMeshes.push(yokeBase);

      for (const ySign of [-1, 1] as const) {
        const armH = spanLen + 0.012;
        const forkArm = new THREE.Mesh(
          new RoundedBoxGeometry(0.024, 0.014, armH, 3, 0.0035),
          mats.ceramicShell,
        );
        forkArm.position.set(0, ySign * (yokeWidth * 0.5 - 0.007), armH * 0.5 + 0.006);
        forkArm.castShadow = true;
        spinGroup.add(forkArm);
        jShellMeshes.push(forkArm);
        shellMeshes.push(forkArm);

        const bearingBoss = new THREE.Mesh(
          new THREE.CylinderGeometry(0.014, 0.014, 0.018, 22),
          mats.brushedTitanium,
        );
        bearingBoss.position.set(0, ySign * (yokeWidth * 0.5 - 0.006), spanLen);
        spinGroup.add(bearingBoss);
      }
    } else if (isOpticalGimbal && i === 1) {
      // Compact Tilt Cradle Shaft inside U-Yoke (camera mounts directly forward along +X)
      const cradleShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.088, 20),
        mats.brushedTitanium,
      );
      cradleShaft.position.set(0, 0, 0);
      spinGroup.add(cradleShaft);
    } else if (spanLen > 0.008) {
      const linkGroup = new THREE.Group();
      const linkDir = nextVec.clone().normalize();
      linkGroup.quaternion.setFromUnitVectors(upY, linkDir);

      // Compute clean trimmed body span between actuator drums
      const widthX = Math.max(0.022, jr * 1.15);
      const depthZ = Math.max(0.02, jr * 0.98);
      const bodyLen = Math.max(0.018, spanLen);

      // Primary sculpted ceramic-white chamfered industrial arm shell
      const armShell = new THREE.Mesh(
        new RoundedBoxGeometry(widthX, bodyLen, depthZ, 4, Math.min(widthX, depthZ) * 0.34),
        mats.ceramicShell,
      );
      armShell.position.y = spanLen * 0.5;
      armShell.castShadow = true;
      armShell.receiveShadow = true;
      linkGroup.add(armShell);
      jShellMeshes.push(armShell);
      shellMeshes.push(armShell);

      // Recessed dark-graphite structural side spine (internal cable conduit look)
      const spine = new THREE.Mesh(
        new RoundedBoxGeometry(
          widthX * 0.46,
          Math.max(0.012, bodyLen * 0.72),
          depthZ * 1.07,
          2,
          0.004,
        ),
        mats.darkGraphite,
      );
      spine.position.y = spanLen * 0.5;
      spine.castShadow = true;
      linkGroup.add(spine);

      // Precision HIYELX Cobalt linear badge inlay along long upper/forearm segments
      if (spanLen >= 0.11) {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(widthX * 1.04, bodyLen * 0.42, 0.0045),
          mats.accentCobalt,
        );
        stripe.position.y = spanLen * 0.52;
        linkGroup.add(stripe);
        jAccentMeshes.push(stripe);
        accentMeshes.push(stripe);
      }

      // Machined clevis yoke collar near joint origin
      const yokeCollar = new THREE.Mesh(
        new THREE.CylinderGeometry(jr * 0.84, jr * 0.88, Math.min(0.024, spanLen * 0.25), 24),
        mats.brushedTitanium,
      );
      yokeCollar.position.y = Math.min(0.016, spanLen * 0.15);
      linkGroup.add(yokeCollar);

      parametricLinkGroup = linkGroup;
      spinGroup.add(linkGroup);
    }

    // Host for real uploaded/library STL or GLB visual CAD mesh on this link
    const customMeshHost = new THREE.Group();
    customMeshHost.name = `custom_mesh_${spec.childLink}`;
    spinGroup.add(customMeshHost);

    // Host for named RobotDesign mounts attached to this link
    const mountHost = new THREE.Group();
    mountHost.name = `mounts_${spec.childLink}`;
    spinGroup.add(mountHost);

    // Per-joint toggleable RGB TF coordinate triad
    const tfGroup = buildFrameTriad(0.056, 0.0017);
    tfGroup.visible = false;
    spinGroup.add(tfGroup);

    jointNodes.push({
      name: spec.name,
      childLink: spec.childLink,
      spinGroup,
      axisUnit,
      accentMeshes: jAccentMeshes,
      shellMeshes: jShellMeshes,
      tfGroup,
      parametricLinkGroup,
      customMeshHost,
      mountHost,
    });

    parentGroup = spinGroup;
  }

  // 3. End-Effector Tool Flange (tool0) mounted directly in final joint's SE(3) frame!
  const toolOffset = chain.toolOffsetXyz ?? ([0, 0, 0.065] as const);
  const toolGroup = new THREE.Group();
  toolGroup.name = "tool0_frame";
  toolGroup.position.set(toolOffset[0], toolOffset[1], toolOffset[2]);
  parentGroup.add(toolGroup);

  const toolMeshHost = new THREE.Group();
  toolMeshHost.name = "custom_mesh_tool0";
  toolGroup.add(toolMeshHost);

  const toolMountHost = new THREE.Group();
  toolMountHost.name = "mounts_tool0";
  toolGroup.add(toolMountHost);

  const toolTfGroup = buildFrameTriad(0.072, 0.0021);
  toolTfGroup.visible = false;
  toolGroup.add(toolTfGroup);

  let jawLeft: THREE.Group | null = null;
  let jawRight: THREE.Group | null = null;
  const renderBuiltInGripper = Boolean(chain.gripper) && !options?.deferGripperToFrameTree;

  if (renderBuiltInGripper) {
    // ISO-9409 stainless tool flange (sits behind TCP so TCP z=0 is right between fingertips!)
    const gScale = isBimanual ? 0.82 : 1.0;
    const isoFlange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.023 * gScale, 0.025 * gScale, 0.012, 24),
      mats.brushedTitanium,
    );
    isoFlange.rotation.x = Math.PI / 2;
    isoFlange.position.z = -0.056 * gScale;
    isoFlange.castShadow = true;
    toolGroup.add(isoFlange);

    const flangeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.0235 * gScale, 0.0024, 10, 24),
      mats.accentCobalt,
    );
    flangeRing.position.z = -0.05 * gScale;
    toolGroup.add(flangeRing);
    accentMeshes.push(flangeRing);

    // Chamfered electric parallel gripper actuator housing
    const body = new THREE.Mesh(
      new RoundedBoxGeometry(0.088 * gScale, 0.032 * gScale, 0.024 * gScale, 3, 0.005),
      mats.ceramicShell,
    );
    body.position.z = -0.038 * gScale;
    body.castShadow = true;
    toolGroup.add(body);
    shellMeshes.push(body);

    // Linear guide rail on front face of gripper body
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(0.082 * gScale, 0.014 * gScale, 0.007 * gScale),
      mats.brushedTitanium,
    );
    rail.position.z = -0.024 * gScale;
    toolGroup.add(rail);

    const buildFinger = (sign: -1 | 1): THREE.Group => {
      const fg = new THREE.Group();
      const carriage = new THREE.Mesh(
        new RoundedBoxGeometry(0.014 * gScale, 0.02 * gScale, 0.014 * gScale, 2, 0.0025),
        mats.darkGraphite,
      );
      carriage.position.set(0, 0, -0.017 * gScale);
      carriage.castShadow = true;
      fg.add(carriage);

      const finger = new THREE.Mesh(
        new RoundedBoxGeometry(0.009 * gScale, 0.016 * gScale, 0.038 * gScale, 2, 0.002),
        mats.brushedTitanium,
      );
      finger.position.set(0, 0, 0.002 * gScale);
      finger.castShadow = true;
      fg.add(finger);

      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(0.0032 * gScale, 0.015 * gScale, 0.024 * gScale),
        mats.rubberPad,
      );
      pad.position.set(-sign * 0.0052 * gScale, 0, 0.008 * gScale);
      fg.add(pad);

      return fg;
    };

    jawLeft = buildFinger(-1);
    jawLeft.position.x = -0.024 * gScale;
    toolGroup.add(jawLeft);

    jawRight = buildFinger(1);
    jawRight.position.x = 0.024 * gScale;
    toolGroup.add(jawRight);
  } else if (isOpticalGimbal) {
    // HIYELX Apollo G2 Forward +X Optical RGB-D Camera Pod + Translucent FOV Cone
    const forwardX = Math.abs(toolOffset[0]) >= Math.abs(toolOffset[2]);
    const podGroup = new THREE.Group();
    if (forwardX) {
      // Point local +Z of the camera barrel along +X boresight!
      podGroup.rotation.y = Math.PI / 2;
      podGroup.position.x = -0.032;
    }
    toolGroup.add(podGroup);

    const camBody = new THREE.Mesh(
      new RoundedBoxGeometry(0.048, 0.068, 0.052, 3, 0.007),
      mats.darkGraphite,
    );
    camBody.position.z = -0.008;
    camBody.castShadow = true;
    podGroup.add(camBody);

    const lensBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.02, 0.024, 26),
      mats.brushedTitanium,
    );
    lensBarrel.rotation.x = Math.PI / 2;
    lensBarrel.position.z = 0.024;
    podGroup.add(lensBarrel);

    const lensGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.004, 24),
      mats.cameraGlass,
    );
    lensGlass.rotation.x = Math.PI / 2;
    lensGlass.position.z = 0.036;
    podGroup.add(lensGlass);

    const camLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.0034, 10, 10),
      mats.statusLedGreen,
    );
    camLed.position.set(0.016, 0.022, 0.016);
    podGroup.add(camLed);

    // Translucent cyan optical FOV viewing cone projecting along boresight!
    if (isOpticalGimbal) {
      const fovConeMat = new THREE.MeshBasicMaterial({
        color: "#0ea5e9",
        transparent: true,
        opacity: 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const fovCone = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 0.44, 24, 1, true),
        fovConeMat,
      );
      // ConeGeometry points apex at +Y and opens toward -Y; orient apex at lens (z=0.038) opening forward along +Z
      fovCone.rotation.x = -Math.PI / 2;
      fovCone.position.z = 0.038 + 0.22;
      podGroup.add(fovCone);
    }
  } else {
    // Clean bare ISO-9409 machined wrist flange when no gripper is attached (or gripper is managed via Frame Tree)
    const bareFlange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.027, 0.014, 28),
      mats.brushedTitanium,
    );
    bareFlange.rotation.x = Math.PI / 2;
    bareFlange.position.z = -0.007;
    bareFlange.castShadow = true;
    toolGroup.add(bareFlange);

    const flangeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.024, 0.0024, 10, 28),
      mats.accentCobalt,
    );
    flangeRing.position.z = -0.002;
    toolGroup.add(flangeRing);
    accentMeshes.push(flangeRing);
  }

  return {
    signature: JSON.stringify({
      id: chain.id,
      archetype,
      skipBase,
      deferGripper: Boolean(options?.deferGripperToFrameTree),
      joints: chain.joints.map((j) => [j.name, j.originXyz, j.originRpy, j.axisXyz]),
      tool: chain.toolOffsetXyz ?? null,
      hasGripper: Boolean(chain.gripper),
    }),
    baseLink: chain.baseLink,
    archetype,
    root,
    baseMeshHost,
    baseMountHost,
    toolGroup,
    toolMeshHost,
    toolMountHost,
    joints: jointNodes,
    toolTfGroup,
    jawLeft,
    jawRight,
    accentMeshes,
    shellMeshes,
  };
}

/**
 * CAD-Grade Real-Time PBR WebGL2 Three.js 3D Robotics Stage shared by HIYELX Motion Planning
 * and Live 3D Physics Simulation. Uses a true URDF-style SE(3) parent-child kinematic tree,
 * offline RoomEnvironment IBL reflections, harmonic-drive axis-aligned joints, sculpted
 * HIYELX Robotics industrial geometry, toggleable RGB TF frames, and velocity-graded paths.
 */
export function WebGLRobotStage(props: WebGLRobotStageProps) {
  const isJsdom = typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");
  const isLight = props.theme === "light";
  const isCompact = Boolean(props.compact);
  const stageThemeAttr = isLight ? "light-studio" : "dark-industrial";
  const containerRef = useRef<HTMLDivElement | null>(null);
  const latestPropsRef = useRef(props);
  latestPropsRef.current = props;

  const engineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    syncScene: () => void;
    applyCamera: (preset: StageCameraPreset, reachM: number, yawOffsetDeg: number) => void;
  } | null>(null);
  // Preserve exact user orbit/zoom/pan across Light <-> Dark stage theme toggles
  const savedCameraViewRef = useRef<{
    readonly pos: readonly [number, number, number];
    readonly target: readonly [number, number, number];
  } | null>(null);
  const lastAppliedCameraKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (isJsdom) return;
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isLight ? 1.0 : 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 520);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = isLight ? "#f4f6f9" : "#0b0f17";
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, isLight ? 7.5 : 8.2, isLight ? 22.0 : 24.0);

    // Offline Procedural HDR Studio IBL (RoomEnvironment) — makes metallic & ceramic PBR pop!
    let envRenderTarget: THREE.WebGLRenderTarget | null = null;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRenderTarget.texture;
      scene.environmentIntensity = isLight ? 0.72 : 0.85;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      // Fallback cleanly to directional 3-point lighting if PMREM is unavailable
    }

    const camera = new THREE.PerspectiveCamera(
      isCompact ? 34 : 38,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 520),
      0.02,
      30,
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.488;
    controls.minDistance = 0.32;
    controls.maxDistance = 12.0;
    controls.autoRotate = Boolean(latestPropsRef.current.autoRotate);
    controls.autoRotateSpeed = latestPropsRef.current.autoRotateSpeed ?? 1.0;

    // 3-Point Studio Lighting (Light Cyclorama or Dark Industrial)
    const hemi = new THREE.HemisphereLight(
      isLight ? "#ffffff" : "#dbeafe",
      isLight ? "#cbd5e1" : "#111827",
      isLight ? 1.15 : 0.72,
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(isLight ? "#fffdf9" : "#fffaf2", isLight ? 2.15 : 2.1);
    keyLight.position.set(1.75, 3.1, 2.1);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(isCompact ? 1024 : 2048, isCompact ? 1024 : 2048);
    keyLight.shadow.camera.near = 0.25;
    keyLight.shadow.camera.far = 9;
    const d = 1.45;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.012;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(isLight ? "#dbeafe" : "#93c5fd", isLight ? 0.9 : 0.85);
    fillLight.position.set(-2.1, 1.55, -1.65);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(isLight ? "#e0f2fe" : "#38bdf8", isLight ? 0.65 : 0.95);
    rimLight.position.set(-1.6, 2.2, -2.4);
    scene.add(rimLight);

    // Matte Floor + Dual-Scale Precision CAD Grid
    const floorMat = new THREE.MeshStandardMaterial({
      color: isLight ? "#f8fafc" : "#0f141e",
      roughness: isLight ? 0.92 : 0.78,
      metalness: isLight ? 0.02 : 0.16,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const gridFine = new THREE.GridHelper(
      isLight ? 8.0 : 7.0,
      isLight ? 80 : 70,
      isLight ? "#dce3ec" : "#1f293b",
      isLight ? "#e8edf3" : "#151c29",
    );
    gridFine.position.y = 0.0006;
    scene.add(gridFine);

    const gridMajor = new THREE.GridHelper(
      isLight ? 8.0 : 7.0,
      isLight ? 16 : 14,
      isLight ? "#94a3b8" : "#3b4c69",
      isLight ? "#cbd5e1" : "#243044",
    );
    gridMajor.position.y = 0.0011;
    scene.add(gridMajor);

    // Floor Workcell Footprint Ring
    const floorReachRing = new THREE.Mesh(
      new THREE.RingGeometry(0.985, 1.0, 64),
      new THREE.MeshBasicMaterial({
        color: isLight ? "#2563eb" : "#38bdf8",
        transparent: true,
        opacity: isLight ? 0.22 : 0.34,
        side: THREE.DoubleSide,
      }),
    );
    floorReachRing.rotation.x = -Math.PI / 2;
    floorReachRing.position.y = 0.0018;
    scene.add(floorReachRing);

    // Z-Up Robotics World Root (rotation.x = -PI/2 maps (x, y, z) -> Three.js (x, z, -y) exactly!)
    const worldZUpRoot = new THREE.Group();
    worldZUpRoot.name = "hiyelx_z_up_world";
    worldZUpRoot.rotation.x = -Math.PI / 2;
    scene.add(worldZUpRoot);

    // World Origin TF Triad (in Z-up coordinates!)
    const worldAxes = buildFrameTriad(0.14, 0.0024);
    worldAxes.position.z = 0.002;
    worldAxes.visible = latestPropsRef.current.showWorldAxes !== false;
    worldZUpRoot.add(worldAxes);

    // HIYELX Robotics Industrial PBR Material Palette
    const robotMats: RobotMaterialPalette = {
      ceramicShell: new THREE.MeshPhysicalMaterial({
        color: isLight ? "#e2e8f0" : "#e9edf2",
        roughness: isLight ? 0.22 : 0.24,
        metalness: isLight ? 0.22 : 0.18,
        clearcoat: isLight ? 0.55 : 0.48,
        clearcoatRoughness: 0.16,
      }),
      ceramicAlert: new THREE.MeshPhysicalMaterial({
        color: "#fb7185",
        roughness: 0.28,
        metalness: 0.18,
        clearcoat: 0.35,
      }),
      darkGraphite: new THREE.MeshPhysicalMaterial({
        color: isLight ? "#1e293b" : "#1b2230",
        roughness: isLight ? 0.32 : 0.30,
        metalness: isLight ? 0.68 : 0.76,
        clearcoat: 0.24,
      }),
      brushedTitanium: new THREE.MeshStandardMaterial({
        color: isLight ? "#94a3b8" : "#cbd5e1",
        roughness: isLight ? 0.24 : 0.20,
        metalness: isLight ? 0.84 : 0.90,
      }),
      accentCobalt: new THREE.MeshStandardMaterial({
        color: isLight ? "#2563eb" : "#38bdf8",
        emissive: isLight ? "#1d4ed8" : "#0284c7",
        emissiveIntensity: isLight ? 0.18 : 0.45,
        roughness: 0.20,
        metalness: 0.46,
      }),
      accentAlert: new THREE.MeshStandardMaterial({
        color: "#f43f5e",
        emissive: "#e11d48",
        emissiveIntensity: 0.58,
        roughness: 0.22,
        metalness: 0.38,
      }),
      rubberPad: new THREE.MeshStandardMaterial({
        color: "#111620",
        roughness: 0.94,
        metalness: 0.04,
      }),
      cameraGlass: new THREE.MeshPhysicalMaterial({
        color: "#38bdf8",
        roughness: 0.05,
        metalness: 0.18,
        clearcoat: 1.0,
      }),
      statusLedGreen: new THREE.MeshBasicMaterial({ color: "#34d399" }),
    };

    const robotMountHost = new THREE.Group();
    worldZUpRoot.add(robotMountHost);
    let currentRig: BuiltRobotRig | null = null;

    // Live Frame Tree host (renders grippers, cameras, LiDARs, IMUs & collision geometries in exact Z-up SE(3) frames)
    const frameTreeHost = new THREE.Group();
    frameTreeHost.name = "hiyelx-frame-tree-host";
    worldZUpRoot.add(frameTreeHost);
    let dynamicFrameEntries: Array<{
      readonly kind: "arm_tip" | "mobile_base";
      readonly node: ResolvedComponentFrame;
      readonly group: THREE.Group;
      readonly localPos: Vec3;
      readonly localRot: Mat3;
      readonly leftJaw?: THREE.Group;
      readonly rightJaw?: THREE.Group;
    }> = [];

    // Live Python SDK `machine.world` objects host (renders boxes/spheres/cylinders on `world` or riding `gripper-1` / `tool0`)
    const liveWorldObjectsHost = new THREE.Group();
    liveWorldObjectsHost.name = "hiyelx-live-world-objects-host";
    worldZUpRoot.add(liveWorldObjectsHost);
    let attachedLiveObjEntries: Array<{
      readonly obj: LiveWorldObject;
      readonly group: THREE.Group;
    }> = [];

    // GPU-side 60 FPS smoothed kinematic pose state (eliminates React re-render & mesh disposal stutter!)
    const displayedJoints: Record<string, number> = {};
    let displayedGripperM = latestPropsRef.current.gripperApertureM;
    let displayedBase = {
      x: latestPropsRef.current.basePose2D?.x ?? 0,
      y: latestPropsRef.current.basePose2D?.y ?? 0,
      theta: latestPropsRef.current.basePose2D?.theta ?? 0,
    };
    let displayedPoseChainId = "";
    let poseInitialized = false;

    const frameGripperMat = new THREE.MeshPhysicalMaterial({
      color: "#0284c7",
      roughness: 0.24,
      metalness: 0.32,
      clearcoat: 0.65,
      emissive: "#0369a1",
      emissiveIntensity: 0.16,
    });
    const frameGeometryFillMat = new THREE.MeshPhysicalMaterial({
      color: "#6366f1",
      roughness: 0.3,
      metalness: 0.1,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const frameGeometryWireMat = new THREE.MeshBasicMaterial({
      color: "#4f46e5",
      wireframe: true,
      transparent: true,
      opacity: 0.55,
    });
    const frameSelectedRingMat = new THREE.MeshBasicMaterial({
      color: "#4f46e5",
      side: THREE.DoubleSide,
    });

    // Companion limbs host (e.g. non-active arm on HIYELX Laocoon B8 rendered simultaneously on the shared torso)
    const companionAccentMat = new THREE.MeshStandardMaterial({
      color: "#64748b",
      emissive: "#475569",
      emissiveIntensity: 0.14,
      roughness: 0.28,
      metalness: 0.45,
    });
    const companionMats: RobotMaterialPalette = {
      ...robotMats,
      accentCobalt: companionAccentMat,
    };
    const companionMountHost = new THREE.Group();
    worldZUpRoot.add(companionMountHost);
    const companionRigs = new Map<string, BuiltRobotRig>();

    // Translucent Sapphire Ghost Target Robot Palette (1:1 kinematic parity with primary rig)
    const ghostShellMat = new THREE.MeshPhysicalMaterial({
      color: "#3b82f6",
      roughness: 0.2,
      metalness: 0.05,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const ghostAccentMat = new THREE.MeshPhysicalMaterial({
      color: "#0ea5e9",
      emissive: "#0284c7",
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const ghostMats: RobotMaterialPalette = {
      ceramicShell: ghostShellMat,
      ceramicAlert: ghostShellMat,
      darkGraphite: ghostAccentMat,
      brushedTitanium: ghostShellMat,
      accentCobalt: ghostAccentMat,
      accentAlert: ghostAccentMat,
      rubberPad: ghostAccentMat,
      cameraGlass: ghostShellMat,
      statusLedGreen: new THREE.MeshBasicMaterial({
        color: "#38bdf8",
        transparent: true,
        opacity: 0.45,
      }),
    };
    const ghostMountHost = new THREE.Group();
    worldZUpRoot.add(ghostMountHost);
    let currentGhostRig: BuiltRobotRig | null = null;

    // Zero-allocation 60 FPS Live TCP / Base Motion Trail (pre-allocated GPU ring buffer)
    const MAX_LIVE_TRAIL_POINTS = 240;
    const liveTrailPositions = new Float32Array(MAX_LIVE_TRAIL_POINTS * 3);
    const liveTrailGeom = new THREE.BufferGeometry();
    const liveTrailAttr = new THREE.BufferAttribute(liveTrailPositions, 3);
    liveTrailAttr.setUsage(THREE.DynamicDrawUsage);
    liveTrailGeom.setAttribute("position", liveTrailAttr);
    liveTrailGeom.setDrawRange(0, 0);
    const liveTrailMat = new THREE.LineBasicMaterial({
      color: "#0ea5e9",
      transparent: true,
      opacity: 0.85,
    });
    const liveTrailLine = new THREE.Line(liveTrailGeom, liveTrailMat);
    liveTrailLine.frustumCulled = false;
    liveTrailLine.visible = false;
    worldZUpRoot.add(liveTrailLine);
    let liveTrailCount = 0;
    let lastTrailResetKey = latestPropsRef.current.trailResetKey ?? 0;

    // Translucent Workspace Reach Dome
    const domeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshBasicMaterial({
        color: "#38bdf8",
        transparent: true,
        opacity: 0.08,
        wireframe: true,
      }),
    );
    scene.add(domeMesh);

    // Industrial Precision 2x2 Drop Pallet Station
    const dropGroup = new THREE.Group();
    const dropDeck = new THREE.Mesh(
      new RoundedBoxGeometry(0.18, 0.018, 0.18, 3, 0.004),
      new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.38, metalness: 0.62 }),
    );
    dropDeck.receiveShadow = true;
    dropDeck.castShadow = true;
    dropGroup.add(dropDeck);

    const dropPad = new THREE.Mesh(
      new THREE.BoxGeometry(0.148, 0.004, 0.148),
      new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.65, metalness: 0.25 }),
    );
    dropPad.position.y = 0.01;
    dropPad.receiveShadow = true;
    dropGroup.add(dropPad);

    const dropReticle = new THREE.Mesh(
      new THREE.RingGeometry(0.052, 0.061, 36),
      new THREE.MeshBasicMaterial({ color: "#10b981", side: THREE.DoubleSide }),
    );
    dropReticle.rotation.x = -Math.PI / 2;
    dropReticle.position.y = 0.0125;
    dropGroup.add(dropReticle);

    // 4 Corner Alignment Brackets on Drop Pallet
    const cornerGeo = new THREE.BoxGeometry(0.016, 0.014, 0.016);
    for (const cx of [-0.072, 0.072]) {
      for (const cz of [-0.072, 0.072]) {
        const bracket = new THREE.Mesh(cornerGeo, robotMats.accentCobalt);
        bracket.position.set(cx, 0.014, cz);
        dropGroup.add(bracket);
      }
    }
    scene.add(dropGroup);

    // Interactive SE(3) Target Gizmo Triad (Z-up robotics host for exact ZYX RPY orientation)
    const gizmoGroup = new THREE.Group();
    const gizmoZUpHost = new THREE.Group();
    gizmoZUpHost.rotation.x = -Math.PI / 2;
    const gizmoTriad = buildFrameTriad(0.082, 0.0026);
    gizmoZUpHost.add(gizmoTriad);
    gizmoGroup.add(gizmoZUpHost);
    const gizmoOrbMat = new THREE.MeshStandardMaterial({
      color: "#f59e0b",
      emissive: "#d97706",
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
    const gizmoOrb = new THREE.Mesh(new THREE.SphereGeometry(0.011, 18, 18), gizmoOrbMat);
    gizmoGroup.add(gizmoOrb);
    const gizmoRingMat = new THREE.MeshBasicMaterial({ color: "#f59e0b" });
    const gizmoRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.024, 0.002, 10, 28),
      gizmoRingMat,
    );
    gizmoRing.rotation.x = Math.PI / 2;
    gizmoGroup.add(gizmoRing);
    scene.add(gizmoGroup);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    const pathGroup = new THREE.Group();
    scene.add(pathGroup);

    const beltTexture = createBeltCanvasTexture();

    // Shared Materials for Dynamic Workcell Hardware
    const convFrameMat = new THREE.MeshStandardMaterial({
      color: "#d1d9e6",
      roughness: 0.28,
      metalness: 0.72,
    });
    const convLegMat = new THREE.MeshStandardMaterial({
      color: "#334155",
      roughness: 0.42,
      metalness: 0.65,
    });
    const convRollerMat = new THREE.MeshStandardMaterial({
      color: "#94a3b8",
      roughness: 0.18,
      metalness: 0.88,
    });
    const convSensorMat = new THREE.MeshStandardMaterial({
      color: "#0f172a",
      roughness: 0.35,
      metalness: 0.5,
    });
    const convLedRunMat = new THREE.MeshBasicMaterial({ color: "#10b981" });
    const convLedIdleMat = new THREE.MeshBasicMaterial({ color: "#f59e0b" });
    const obsMat = new THREE.MeshPhysicalMaterial({
      color: "#f43f5e",
      roughness: 0.22,
      metalness: 0.05,
      transparent: true,
      opacity: 0.28,
    });
    const obsWireMat = new THREE.MeshBasicMaterial({
      color: "#e11d48",
      wireframe: true,
      transparent: true,
      opacity: 0.38,
    });
    const haloMat = new THREE.MeshBasicMaterial({ color: "#2563eb", side: THREE.DoubleSide });
    const velArrowMat = new THREE.MeshBasicMaterial({ color: "#0284c7" });
    const tubeTrailMat = new THREE.MeshStandardMaterial({
      color: "#2563eb",
      emissive: "#1d4ed8",
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    const tubePlanMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.15,
    });

    const mountCollarMat = new THREE.MeshStandardMaterial({
      color: "#10b981",
      emissive: "#059669",
      emissiveIntensity: 0.25,
      roughness: 0.3,
      metalness: 0.45,
    });
    const sharedMaterials = new Set<THREE.Material>([
      floorMat,
      mountCollarMat,
      robotMats.ceramicShell,
      robotMats.ceramicAlert,
      robotMats.darkGraphite,
      robotMats.brushedTitanium,
      robotMats.accentCobalt,
      robotMats.accentAlert,
      robotMats.rubberPad,
      robotMats.cameraGlass,
      robotMats.statusLedGreen,
      companionAccentMat,
      ghostShellMat,
      ghostAccentMat,
      ghostMats.statusLedGreen,
      gizmoOrbMat,
      gizmoRingMat,
      convFrameMat,
      convLegMat,
      convRollerMat,
      convSensorMat,
      convLedRunMat,
      convLedIdleMat,
      obsMat,
      obsWireMat,
      haloMat,
      velArrowMat,
      tubeTrailMat,
      tubePlanMat,
    ]);

    function disposeChildren(group: THREE.Group) {
      while (group.children.length > 0) {
        const child = group.children[0]!;
        group.remove(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (!mat || sharedMaterials.has(mat)) continue;
              if ("map" in mat && mat.map instanceof THREE.Texture && mat.map !== beltTexture) {
                mat.map.dispose();
              }
              mat.dispose();
            }
          }
        });
      }
    }

    function applyCamera(preset: StageCameraPreset, reachM: number, yawOffsetDeg: number) {
      const r = Math.max(0.54, reachM);
      const target = new THREE.Vector3(0.03, r * 0.32, 0);
      controls.target.copy(target);
      const yawRad = (yawOffsetDeg * Math.PI) / 180;
      const dist = r * 1.82;
      if (preset === "top") {
        camera.position.set(0.001, dist * 1.25, 0.01);
      } else if (preset === "front") {
        camera.position.set(Math.sin(yawRad) * dist, r * 0.42, Math.cos(yawRad) * dist);
      } else if (preset === "side") {
        camera.position.set(dist, r * 0.42, 0.05);
      } else {
        const baseYaw = Math.PI * 0.23 + yawRad;
        camera.position.set(
          Math.sin(baseYaw) * dist * 0.94,
          r * 0.86,
          Math.cos(baseYaw) * dist * 0.94,
        );
      }
      controls.update();
    }

    let disposed = false;
    let meshSyncGeneration = 0;
    const loadedMeshIdByHost = new Map<THREE.Group, string>();
    let lastMountsSignature = "";

    function ensureRobotRig(
      chain: KinematicChainSpec,
      deferGripperToFrameTree: boolean,
    ): BuiltRobotRig {
      const archetype = resolveRigArchetype(chain);
      const nextSig =
        archetype === "amr_diff"
          ? JSON.stringify({
              id: chain.id,
              archetype: "amr_diff",
              joints: chain.joints.map((j) => [j.name, j.originXyz, j.axisXyz]),
            })
          : JSON.stringify({
              id: chain.id,
              archetype,
              skipBase: false,
              deferGripper: deferGripperToFrameTree,
              joints: chain.joints.map((j) => [j.name, j.originXyz, j.originRpy, j.axisXyz]),
              tool: chain.toolOffsetXyz ?? null,
              hasGripper: Boolean(chain.gripper),
            });
      if (currentRig && currentRig.signature === nextSig) {
        return currentRig;
      }
      disposeChildren(robotMountHost);
      loadedMeshIdByHost.clear();
      lastMountsSignature = "";
      currentRig = buildIndustrialRobotRig(chain, robotMats, { deferGripperToFrameTree });
      robotMountHost.add(currentRig.root);
      return currentRig;
    }

    function syncFrameTreeNodes(
      frameTree: MachineFrameTreeResult | null | undefined,
      gripperApertureM: number,
      showFrames: boolean,
      hiddenIds: ReadonlySet<string> | undefined,
      selectedFrameId: string | null | undefined,
    ) {
      disposeChildren(frameTreeHost);
      dynamicFrameEntries = [];
      if (!frameTree || frameTree.nodes.length === 0) return;

      for (const node of frameTree.nodes) {
        if (hiddenIds?.has(node.id)) continue;

        const isSelected = selectedFrameId === node.id;

        // Articulated arm joints and mobile wheels are already rendered by the primary 3D robot rig.
        // Only render a lightweight TF triad / selection marker when TF overlay or selection is active!
        if (node.isArticulatedRigPart) {
          if (!showFrames && !isSelected) continue;
          const markerGroup = new THREE.Group();
          markerGroup.name = `frame_node_${node.id}`;
          markerGroup.position.set(
            node.worldPositionM[0],
            node.worldPositionM[1],
            node.worldPositionM[2],
          );
          markerGroup.quaternion.copy(mat3ToThreeQuaternion(node.worldRotation));
          markerGroup.add(buildFrameTriad(isSelected ? 0.082 : 0.052, isSelected ? 0.0024 : 0.0016));
          if (isSelected) {
            markerGroup.add(
              new THREE.Mesh(new THREE.RingGeometry(0.052, 0.062, 28), frameSelectedRingMat),
            );
          }
          frameTreeHost.add(markerGroup);
          if (node.attachedToArmTip && node.localOffsetFromArmTipM && node.localRotationFromArmTip) {
            dynamicFrameEntries.push({
              kind: "arm_tip",
              node,
              group: markerGroup,
              localPos: node.localOffsetFromArmTipM,
              localRot: node.localRotationFromArmTip,
            });
          } else if (
            node.attachedToMobileBase &&
            node.localOffsetFromBaseM &&
            node.localRotationFromBase
          ) {
            dynamicFrameEntries.push({
              kind: "mobile_base",
              node,
              group: markerGroup,
              localPos: node.localOffsetFromBaseM,
              localRot: node.localRotationFromBase,
            });
          }
          continue;
        }

        const nodeGroup = new THREE.Group();
        nodeGroup.name = `frame_node_${node.id}`;
        nodeGroup.position.set(
          node.worldPositionM[0],
          node.worldPositionM[1],
          node.worldPositionM[2],
        );
        nodeGroup.quaternion.copy(mat3ToThreeQuaternion(node.worldRotation));

        let leftJawGroup: THREE.Group | undefined;
        let rightJawGroup: THREE.Group | undefined;

        if (node.visualKind === "gripper") {
          // Sculpted cobalt-cyan parallel gripper assembly (tip origin at local z=0, body extends cleanly toward -Z!)
          const body = new THREE.Mesh(
            new RoundedBoxGeometry(0.09, 0.036, 0.032, 3, 0.006),
            frameGripperMat,
          );
          body.position.z = -0.044;
          body.castShadow = true;
          nodeGroup.add(body);

          const collar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.024, 0.026, 0.018, 24),
            robotMats.brushedTitanium,
          );
          collar.rotation.x = Math.PI / 2;
          collar.position.z = -0.068;
          collar.castShadow = true;
          nodeGroup.add(collar);

          const clampedAp = Math.max(0, Math.min(0.085, gripperApertureM));
          const halfSpread = 0.011 + (clampedAp / 0.085) * 0.028;
          for (const sign of [-1, 1] as const) {
            const jawGrp = new THREE.Group();
            jawGrp.position.set(sign * halfSpread, 0, 0);
            const finger = new THREE.Mesh(
              new RoundedBoxGeometry(0.011, 0.018, 0.044, 2, 0.0025),
              frameGripperMat,
            );
            finger.position.set(0, 0, -0.006);
            finger.castShadow = true;
            jawGrp.add(finger);

            const pad = new THREE.Mesh(
              new THREE.BoxGeometry(0.0035, 0.016, 0.026),
              robotMats.rubberPad,
            );
            pad.position.set(-sign * 0.006, 0, 0.002);
            jawGrp.add(pad);

            nodeGroup.add(jawGrp);
            if (sign === -1) leftJawGroup = jawGrp;
            else rightJawGroup = jawGrp;
          }

          // When mounted on an arm flange with offset (e.g. z = 115..196 mm), draw machined ISO extension tube
          // inside `nodeGroup` so it rotates and translates in exact 60 FPS lockstep with the moving arm!
          if (node.attachedToArmTip && node.localOffsetFromArmTipM) {
            const localDist = Math.hypot(
              node.localOffsetFromArmTipM[0],
              node.localOffsetFromArmTipM[1],
              node.localOffsetFromArmTipM[2],
            );
            if (localDist > 0.075) {
              const shaftLen = Math.max(0.01, localDist - 0.068);
              const shaft = new THREE.Mesh(
                new THREE.CylinderGeometry(0.016, 0.019, shaftLen, 20),
                robotMats.brushedTitanium,
              );
              shaft.rotation.x = Math.PI / 2;
              shaft.position.z = -0.068 - shaftLen * 0.5;
              shaft.castShadow = true;
              nodeGroup.add(shaft);
            }
          }
        } else if (node.visualKind === "camera") {
          const camBody = new THREE.Mesh(
            new RoundedBoxGeometry(0.048, 0.068, 0.042, 3, 0.006),
            robotMats.darkGraphite,
          );
          camBody.castShadow = true;
          nodeGroup.add(camBody);

          const lens = new THREE.Mesh(
            new THREE.CylinderGeometry(0.016, 0.018, 0.022, 22),
            robotMats.brushedTitanium,
          );
          lens.rotation.x = Math.PI / 2;
          lens.position.z = 0.026;
          nodeGroup.add(lens);

          const glass = new THREE.Mesh(
            new THREE.CylinderGeometry(0.013, 0.013, 0.004, 20),
            robotMats.cameraGlass,
          );
          glass.rotation.x = Math.PI / 2;
          glass.position.z = 0.037;
          nodeGroup.add(glass);

          const fovMat = new THREE.MeshBasicMaterial({
            color: "#0ea5e9",
            transparent: true,
            opacity: 0.1,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const fov = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 20, 1, true), fovMat);
          fov.rotation.x = -Math.PI / 2;
          fov.position.z = 0.038 + 0.14;
          nodeGroup.add(fov);
        } else if (node.visualKind === "lidar") {
          const turret = new THREE.Mesh(
            new THREE.CylinderGeometry(0.034, 0.038, 0.042, 24),
            robotMats.darkGraphite,
          );
          turret.rotation.x = Math.PI / 2;
          turret.position.z = 0.021;
          turret.castShadow = true;
          nodeGroup.add(turret);

          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.036, 0.003, 10, 28),
            robotMats.accentCobalt,
          );
          ring.position.z = 0.028;
          nodeGroup.add(ring);
        } else if (node.visualKind === "imu") {
          const pcb = new THREE.Mesh(
            new RoundedBoxGeometry(0.036, 0.036, 0.014, 2, 0.003),
            robotMats.accentCobalt,
          );
          pcb.castShadow = true;
          nodeGroup.add(pcb);
        } else if (node.visualKind !== "arm") {
          const block = new THREE.Mesh(
            new RoundedBoxGeometry(0.045, 0.045, 0.045, 2, 0.005),
            robotMats.brushedTitanium,
          );
          block.castShadow = true;
          nodeGroup.add(block);
        }

        // Collision Geometry Overlay:
        // Always show static world fixture collision boxes; only show robot-mounted collision envelopes
        // when TF frames are enabled or the specific component is selected (avoids cluttering robot meshes).
        const showCollisionEnvelope =
          Boolean(node.geometryM) &&
          (showFrames || isSelected || (!node.attachedToMobileBase && !node.attachedToArmTip));
        if (showCollisionEnvelope && node.geometryM) {
          const g = node.geometryM;
          let geomGeo: THREE.BufferGeometry | null = null;
          if (g.type === "box" && g.xM && g.yM && g.zM) {
            geomGeo = new THREE.BoxGeometry(g.xM, g.yM, g.zM);
          } else if (g.type === "sphere" && g.rM) {
            geomGeo = new THREE.SphereGeometry(g.rM, 20, 16);
          } else if (g.type === "capsule" && g.rM && g.lM) {
            geomGeo = new THREE.CapsuleGeometry(g.rM, Math.max(0.005, g.lM - 2 * g.rM), 8, 18);
          }
          if (geomGeo) {
            const fillMesh = new THREE.Mesh(geomGeo, frameGeometryFillMat);
            const wireMesh = new THREE.Mesh(geomGeo, frameGeometryWireMat);
            if (g.type === "capsule") {
              fillMesh.rotation.x = Math.PI / 2;
              wireMesh.rotation.x = Math.PI / 2;
            }
            nodeGroup.add(fillMesh);
            nodeGroup.add(wireMesh);
          }
        }

        // Frame RGB Coordinate Triad (shown when showFrames is active, mounted on arm tip, or selected)
        if (showFrames || isSelected || (node.parentId !== "world" && !node.attachedToMobileBase)) {
          nodeGroup.add(buildFrameTriad(isSelected ? 0.082 : 0.058, isSelected ? 0.0024 : 0.0017));
        }
        if (isSelected) {
          const selRing = new THREE.Mesh(new THREE.RingGeometry(0.052, 0.062, 28), frameSelectedRingMat);
          nodeGroup.add(selRing);
        }

        frameTreeHost.add(nodeGroup);

        if (node.attachedToArmTip && node.localOffsetFromArmTipM && node.localRotationFromArmTip) {
          dynamicFrameEntries.push({
            kind: "arm_tip",
            node,
            group: nodeGroup,
            localPos: node.localOffsetFromArmTipM,
            localRot: node.localRotationFromArmTip,
            ...(leftJawGroup ? { leftJaw: leftJawGroup } : {}),
            ...(rightJawGroup ? { rightJaw: rightJawGroup } : {}),
          });
        } else if (
          node.attachedToMobileBase &&
          node.localOffsetFromBaseM &&
          node.localRotationFromBase
        ) {
          dynamicFrameEntries.push({
            kind: "mobile_base",
            node,
            group: nodeGroup,
            localPos: node.localOffsetFromBaseM,
            localRot: node.localRotationFromBase,
          });
        }
      }
    }

    const WORLD_IDENTITY_MAT3: Mat3 = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];

    function syncLiveWorldObjects(
      worldObjects: readonly LiveWorldObject[] | undefined,
      chain: KinematicChainSpec,
      activeJoints: JointPositions,
      frameTree: MachineFrameTreeResult | null | undefined,
      showFrames: boolean,
      hiddenIds: ReadonlySet<string> | undefined,
      selectedFrameId: string | null | undefined,
    ) {
      disposeChildren(liveWorldObjectsHost);
      attachedLiveObjEntries = [];
      if (!worldObjects || worldObjects.length === 0) return;

      let cachedFlangePose: { readonly pos: Vec3; readonly rot: Mat3 } | null = null;
      const getFlangePose = (): { readonly pos: Vec3; readonly rot: Mat3 } => {
        if (cachedFlangePose) return cachedFlangePose;
        const fkFrames = computeForwardKinematicsFrames(chain, activeJoints);
        const flange = fkFrames[fkFrames.length - 1] ?? {
          position: [0, 0, 0] as Vec3,
          rotation: WORLD_IDENTITY_MAT3,
        };
        if (frameTree?.armBaseTransform) {
          const base = frameTree.armBaseTransform;
          cachedFlangePose = {
            pos: transformPoint(base.rotation, base.positionM, flange.position),
            rot: multiplyMat3(base.rotation, flange.rotation),
          };
        } else {
          cachedFlangePose = { pos: flange.position, rot: flange.rotation };
        }
        return cachedFlangePose;
      };

      for (const obj of worldObjects) {
        if (hiddenIds?.has(obj.id)) continue;
        if (obj.parent !== "world" && hiddenIds?.has(obj.parent)) continue;

        let parentPos: Vec3 = [0, 0, 0];
        let parentRot: Mat3 = WORLD_IDENTITY_MAT3;

        if (obj.parent !== "world") {
          const matchedNode = frameTree?.nodeById.get(obj.parent);
          if (matchedNode && matchedNode.visualKind !== "arm") {
            parentPos = matchedNode.worldPositionM;
            parentRot = matchedNode.worldRotation;
          } else if (
            obj.parent.toLowerCase().includes("gripper") &&
            frameTree?.attachedGripperNode
          ) {
            parentPos = frameTree.attachedGripperNode.worldPositionM;
            parentRot = frameTree.attachedGripperNode.worldRotation;
          } else {
            const flangePose = getFlangePose();
            parentPos = flangePose.pos;
            parentRot = flangePose.rot;
          }
        }

        const [ox, oy, oz, th] = obj.orientation_ov_deg;
        const localRot = orientationVectorDegreesToMat3({ x: ox, y: oy, z: oz, th });
        const worldPos = transformPoint(parentRot, parentPos, obj.position_m);
        const worldRot = multiplyMat3(parentRot, localRot);

        const isSelected = selectedFrameId === obj.id;
        const objGroup = new THREE.Group();
        objGroup.name = `live_world_obj_${obj.id}`;
        objGroup.position.set(worldPos[0], worldPos[1], worldPos[2]);
        objGroup.quaternion.copy(mat3ToThreeQuaternion(worldRot));

        const [sx, sy, sz] = obj.size_m;
        let geom: THREE.BufferGeometry;
        let rotateCylinderToZUp = false;
        if (obj.shape === "sphere") {
          geom = new THREE.SphereGeometry(Math.max(0.005, sx * 0.5), 26, 18);
        } else if (obj.shape === "cylinder") {
          geom = new THREE.CylinderGeometry(
            Math.max(0.005, sx * 0.5),
            Math.max(0.005, sy * 0.5),
            Math.max(0.005, sz),
            26,
          );
          rotateCylinderToZUp = true;
        } else {
          geom = new RoundedBoxGeometry(
            sx,
            sy,
            sz,
            3,
            Math.min(sx, sy, sz) * 0.12,
          );
        }

        const mat = new THREE.MeshPhysicalMaterial({
          color: obj.color,
          roughness: 0.32,
          metalness: 0.14,
          clearcoat: 0.36,
          emissive: isSelected || obj.parent !== "world" ? obj.color : "#000000",
          emissiveIntensity: isSelected ? 0.24 : obj.parent !== "world" ? 0.1 : 0,
        });
        const mesh = new THREE.Mesh(geom, mat);
        if (rotateCylinderToZUp) {
          mesh.rotation.x = Math.PI / 2;
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        objGroup.add(mesh);

        if (showFrames || isSelected || obj.parent !== "world") {
          objGroup.add(buildFrameTriad(isSelected ? 0.068 : 0.044, 0.0016));
        }
        if (isSelected) {
          const ringRadius = Math.max(sx, sy) * 0.68;
          const selRing = new THREE.Mesh(
            new THREE.RingGeometry(ringRadius, ringRadius + 0.01, 28),
            frameSelectedRingMat,
          );
          objGroup.add(selRing);
        }

        liveWorldObjectsHost.add(objGroup);
        if (obj.parent !== "world") {
          attachedLiveObjEntries.push({ obj, group: objGroup });
        }
      }
    }

    /**
     * Zero-allocation O(DOF) 60 FPS GPU pose smoother. Runs directly inside Three.js's
     * native `requestAnimationFrame` loop so streaming Python SDK updates glide smoothly
     * without ever tearing down or re-allocating Three.js scene geometry.
     */
    function applyLiveKinematicPose(dtSec: number, immediate: boolean) {
      const rig = currentRig;
      if (!rig) return;
      const p = latestPropsRef.current;

      const chainSwitched = displayedPoseChainId !== p.chain.id;
      const snapNow = immediate || !poseInitialized || chainSwitched;
      if (chainSwitched) {
        displayedPoseChainId = p.chain.id;
        for (const key of Object.keys(displayedJoints)) {
          delete displayedJoints[key];
        }
      }

      const jointAlpha = snapNow ? 1 : 1 - Math.exp(-16 * dtSec);
      const gripAlpha = snapNow ? 1 : 1 - Math.exp(-18 * dtSec);
      const baseAlpha = snapNow ? 1 : 1 - Math.exp(-11 * dtSec);

      for (const jNode of rig.joints) {
        const targetAngle = p.activeJoints[jNode.name] ?? 0;
        const prevAngle =
          snapNow || displayedJoints[jNode.name] === undefined
            ? targetAngle
            : displayedJoints[jNode.name]!;
        const nextAngle =
          Math.abs(targetAngle - prevAngle) < 1e-4
            ? targetAngle
            : prevAngle + (targetAngle - prevAngle) * jointAlpha;
        displayedJoints[jNode.name] = nextAngle;
        jNode.spinGroup.quaternion.setFromAxisAngle(jNode.axisUnit, nextAngle);
      }

      // Smoothly articulate parallel gripper jaws in tool0 frame
      const maxAp = p.chain.gripper?.maxApertureM ?? 0.08;
      const targetAp = Math.max(0, Math.min(maxAp, p.gripperApertureM));
      displayedGripperM =
        snapNow || Math.abs(targetAp - displayedGripperM) < 1e-4
          ? targetAp
          : displayedGripperM + (targetAp - displayedGripperM) * gripAlpha;
      if (rig.jawLeft && rig.jawRight) {
        const halfSpread = 0.009 + (displayedGripperM / Math.max(0.01, maxAp)) * 0.028;
        rig.jawLeft.position.x = -halfSpread;
        rig.jawRight.position.x = halfSpread;
      }

      // Smooth planar 2D mobile base (both Lagari R2 AMR and Hera M6 Mobile Manipulator)
      if ((rig.archetype === "amr_diff" || rig.archetype === "mobile_manipulator") && p.basePose2D) {
        const tx = p.basePose2D.x;
        const ty = p.basePose2D.y;
        const tt = p.basePose2D.theta;
        if (snapNow) {
          displayedBase = { x: tx, y: ty, theta: tt };
        } else {
          const dTheta =
            ((((tt - displayedBase.theta + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) %
              (2 * Math.PI)) -
            Math.PI;
          displayedBase = {
            x:
              Math.abs(tx - displayedBase.x) < 1e-4
                ? tx
                : displayedBase.x + (tx - displayedBase.x) * baseAlpha,
            y:
              Math.abs(ty - displayedBase.y) < 1e-4
                ? ty
                : displayedBase.y + (ty - displayedBase.y) * baseAlpha,
            theta: Math.abs(dTheta) < 1e-4 ? tt : displayedBase.theta + dTheta * baseAlpha,
          };
        }
        robotMountHost.visible = true;
        robotMountHost.position.set(displayedBase.x, displayedBase.y, 0);
        robotMountHost.rotation.set(0, 0, displayedBase.theta);
      }

      // Keep grasped/attached Python SDK objects rigidly locked to the 60 FPS smoothed flange,
      // and append live TCP/Base world positions into the zero-allocation 60 FPS motion trail.
      const needsTrailSample = Boolean(p.showTrail);
      const resetKey = p.trailResetKey ?? 0;
      if (resetKey !== lastTrailResetKey || chainSwitched || !needsTrailSample) {
        lastTrailResetKey = resetKey;
        liveTrailCount = 0;
        liveTrailGeom.setDrawRange(0, 0);
      }
      liveTrailLine.visible = needsTrailSample;

      if (dynamicFrameEntries.length > 0 || attachedLiveObjEntries.length > 0 || needsTrailSample) {
        const isMobileRig = rig.archetype === "amr_diff" || rig.archetype === "mobile_manipulator";
        const basePos: Vec3 = isMobileRig ? [displayedBase.x, displayedBase.y, 0] : [0, 0, 0];
        const baseCos = isMobileRig ? Math.cos(displayedBase.theta) : 1;
        const baseSin = isMobileRig ? Math.sin(displayedBase.theta) : 0;
        const baseRot: Mat3 = isMobileRig
          ? [
              [baseCos, -baseSin, 0],
              [baseSin, baseCos, 0],
              [0, 0, 1],
            ]
          : WORLD_IDENTITY_MAT3;

        let flangePos: Vec3 = [displayedBase.x, displayedBase.y, 0.04];
        let flangeRot: Mat3 = baseRot;
        if (rig.archetype !== "amr_diff") {
          const fkFrames = computeForwardKinematicsFrames(p.chain, displayedJoints);
          const flange = fkFrames[fkFrames.length - 1] ?? {
            position: [0, 0, 0] as Vec3,
            rotation: WORLD_IDENTITY_MAT3,
          };
          flangePos = flange.position;
          flangeRot = flange.rotation;
          if (rig.archetype === "mobile_manipulator") {
            flangePos = transformPoint(baseRot, basePos, flange.position);
            flangeRot = multiplyMat3(baseRot, flange.rotation);
          } else if (p.frameTree?.armBaseTransform) {
            const armBase = p.frameTree.armBaseTransform;
            flangePos = transformPoint(armBase.rotation, armBase.positionM, flange.position);
            flangeRot = multiplyMat3(armBase.rotation, flange.rotation);
          }
        }

        // 1. Update every mobile-base-mounted & arm-tip-mounted Frame Tree node in 60 FPS lockstep!
        const liveDynamicPoseById = new Map<string, { readonly pos: Vec3; readonly rot: Mat3 }>();
        const clampedFrameAp = Math.max(0, Math.min(0.085, displayedGripperM));
        const frameHalfSpread = 0.011 + (clampedFrameAp / 0.085) * 0.028;

        for (const df of dynamicFrameEntries) {
          const parentPos = df.kind === "arm_tip" ? flangePos : basePos;
          const parentRot = df.kind === "arm_tip" ? flangeRot : baseRot;
          const wPos = transformPoint(parentRot, parentPos, df.localPos);
          const wRot = multiplyMat3(parentRot, df.localRot);
          df.group.position.set(wPos[0], wPos[1], wPos[2]);
          df.group.quaternion.copy(mat3ToThreeQuaternion(wRot));
          if (df.leftJaw && df.rightJaw) {
            df.leftJaw.position.x = -frameHalfSpread;
            df.rightJaw.position.x = frameHalfSpread;
          }
          liveDynamicPoseById.set(df.node.id, { pos: wPos, rot: wRot });
        }

        // Resolve active TCP tip (including mounted gripper frame offset when present)
        const attachedGripper = p.frameTree?.attachedGripperNode;
        const gripperTipPose =
          attachedGripper && liveDynamicPoseById.has(attachedGripper.id)
            ? liveDynamicPoseById.get(attachedGripper.id)!
            : attachedGripper?.localOffsetFromArmTipM && attachedGripper?.localRotationFromArmTip
              ? {
                  pos: transformPoint(flangeRot, flangePos, attachedGripper.localOffsetFromArmTipM),
                  rot: multiplyMat3(flangeRot, attachedGripper.localRotationFromArmTip),
                }
              : { pos: flangePos, rot: flangeRot };

        // 2. Keep grasped/attached Python SDK objects rigidly locked to their real moving parent frame!
        for (const entry of attachedLiveObjEntries) {
          const matchedDynamic = liveDynamicPoseById.get(entry.obj.parent);
          const parentPose = matchedDynamic
            ? matchedDynamic
            : entry.obj.parent.toLowerCase().includes("gripper")
              ? gripperTipPose
              : { pos: flangePos, rot: flangeRot };
          const [ox, oy, oz, th] = entry.obj.orientation_ov_deg;
          const localRot = orientationVectorDegreesToMat3({ x: ox, y: oy, z: oz, th });
          const worldPos = transformPoint(parentPose.rot, parentPose.pos, entry.obj.position_m);
          const worldRot = multiplyMat3(parentPose.rot, localRot);
          entry.group.position.set(worldPos[0], worldPos[1], worldPos[2]);
          entry.group.quaternion.copy(mat3ToThreeQuaternion(worldRot));
        }

        const trailPos = gripperTipPose.pos;
        if (needsTrailSample) {
          let shouldAppend = liveTrailCount === 0;
          if (!shouldAppend) {
            const lastIdx = (liveTrailCount - 1) * 3;
            const dx = trailPos[0] - liveTrailPositions[lastIdx]!;
            const dy = trailPos[1] - liveTrailPositions[lastIdx + 1]!;
            const dz = trailPos[2] - liveTrailPositions[lastIdx + 2]!;
            shouldAppend = dx * dx + dy * dy + dz * dz > 0.005 * 0.005;
          }
          if (shouldAppend) {
            if (liveTrailCount >= MAX_LIVE_TRAIL_POINTS) {
              liveTrailPositions.copyWithin(0, 3);
              liveTrailCount = MAX_LIVE_TRAIL_POINTS - 1;
            }
            const writeIdx = liveTrailCount * 3;
            liveTrailPositions[writeIdx] = trailPos[0];
            liveTrailPositions[writeIdx + 1] = trailPos[1];
            liveTrailPositions[writeIdx + 2] = trailPos[2];
            liveTrailCount += 1;
            liveTrailAttr.needsUpdate = true;
            liveTrailGeom.setDrawRange(0, liveTrailCount);
          }
        }
      }

      // Keep SE(3) target gizmo synced with zero allocation
      if (p.targetPos) {
        gizmoGroup.visible = true;
        gizmoGroup.position.copy(toThree(p.targetPos.x, p.targetPos.y, p.targetPos.z));
        if (p.targetRpy) {
          gizmoTriad.quaternion.setFromEuler(
            new THREE.Euler(p.targetRpy.roll, p.targetRpy.pitch, p.targetRpy.yaw, "ZYX"),
          );
        } else {
          gizmoTriad.quaternion.identity();
        }
      }

      poseInitialized = true;
    }

    function syncCompanionLimbs(
      limbs: readonly CompanionLimbStageInput[] | undefined,
      showFrames: boolean,
    ) {
      if (!limbs || limbs.length === 0) {
        if (companionRigs.size > 0) {
          disposeChildren(companionMountHost);
          companionRigs.clear();
        }
        return;
      }
      const wantedKeys = new Set(limbs.map((l) => l.groupId));
      for (const [key, rig] of Array.from(companionRigs.entries())) {
        if (!wantedKeys.has(key)) {
          companionMountHost.remove(rig.root);
          companionRigs.delete(key);
        }
      }
      for (const limb of limbs) {
        const archetype = resolveRigArchetype(limb.chain);
        const expectedSig = JSON.stringify({
          id: limb.chain.id,
          archetype,
          skipBase: true,
          joints: limb.chain.joints.map((j) => [j.name, j.originXyz, j.originRpy, j.axisXyz]),
          tool: limb.chain.toolOffsetXyz ?? null,
          hasGripper: Boolean(limb.chain.gripper),
        });
        let cRig = companionRigs.get(limb.groupId);
        if (!cRig || cRig.signature !== expectedSig) {
          if (cRig) companionMountHost.remove(cRig.root);
          cRig = buildIndustrialRobotRig(limb.chain, companionMats, { skipBase: true });
          companionMountHost.add(cRig.root);
          companionRigs.set(limb.groupId, cRig);
        }
        for (const jNode of cRig.joints) {
          const angle = limb.joints[jNode.name] ?? 0;
          jNode.spinGroup.quaternion.setFromAxisAngle(jNode.axisUnit, angle);
          jNode.tfGroup.visible = showFrames;
        }
        cRig.toolTfGroup.visible = showFrames;
        if (cRig.jawLeft && cRig.jawRight) {
          const maxAp = limb.chain.gripper?.maxApertureM ?? 0.068;
          const ap = Math.max(0, Math.min(maxAp, limb.gripperApertureM ?? maxAp * 0.7));
          const halfSpread = 0.008 + (ap / Math.max(0.01, maxAp)) * 0.022;
          cRig.jawLeft.position.x = -halfSpread;
          cRig.jawRight.position.x = halfSpread;
        }
      }
    }

    function syncCustomCadMeshes(
      rig: BuiltRobotRig,
      overrides: Readonly<Record<string, LinkVisualMeshOverride>> | undefined,
      fetchMeshBuffer: ((meshPath: string) => Promise<ArrayBuffer>) | undefined,
    ) {
      const slots: readonly {
        readonly host: THREE.Group;
        readonly parametric: THREE.Group | null;
        readonly keys: readonly string[];
      }[] = [
        { host: rig.baseMeshHost, parametric: null, keys: [rig.baseLink, "base_link"] },
        ...rig.joints.map((j) => ({
          host: j.customMeshHost,
          parametric: j.parametricLinkGroup,
          keys: [j.childLink, j.name],
        })),
        { host: rig.toolMeshHost, parametric: null, keys: ["tool0", "end_effector"] },
      ];

      for (const slot of slots) {
        let matched: LinkVisualMeshOverride | undefined;
        if (overrides) {
          for (const key of slot.keys) {
            if (overrides[key]) {
              matched = overrides[key];
              break;
            }
          }
        }
        const currentId = loadedMeshIdByHost.get(slot.host) ?? "";
        const nextId = matched?.id ?? "";
        if (currentId === nextId) {
          continue;
        }
        if (!matched) {
          disposeCadMeshChildren(slot.host, sharedMaterials);
          loadedMeshIdByHost.delete(slot.host);
          if (slot.parametric) slot.parametric.visible = true;
          continue;
        }

        const expectedGen = ++meshSyncGeneration;
        const targetSpec = matched;
        loadedMeshIdByHost.set(slot.host, nextId);
        void loadCadMeshObject(targetSpec, robotMats.ceramicShell, fetchMeshBuffer)
          .then((loadedObj) => {
            if (
              disposed ||
              loadedMeshIdByHost.get(slot.host) !== targetSpec.id ||
              meshSyncGeneration < expectedGen
            ) {
              disposeCadMeshChildren(loadedObj, sharedMaterials);
              return;
            }
            disposeCadMeshChildren(slot.host, sharedMaterials);
            slot.host.add(loadedObj);
            if (slot.parametric) slot.parametric.visible = false;
          })
          .catch(() => {
            // Keep parametric HIYELX geometry visible if mesh loading fails.
            if (loadedMeshIdByHost.get(slot.host) === targetSpec.id) {
              loadedMeshIdByHost.delete(slot.host);
              if (slot.parametric) slot.parametric.visible = true;
            }
          });
      }
    }

    function syncMountFrames(
      rig: BuiltRobotRig,
      mounts: readonly StageMountFrameSpec[] | undefined,
    ) {
      const nextSig = JSON.stringify(mounts ?? []);
      if (nextSig === lastMountsSignature) return;
      lastMountsSignature = nextSig;

      disposeChildren(rig.baseMountHost);
      disposeChildren(rig.toolMountHost);
      for (const jNode of rig.joints) {
        disposeChildren(jNode.mountHost);
      }

      if (!mounts || mounts.length === 0) return;

      const hostByLink = new Map<string, THREE.Group>();
      hostByLink.set(rig.baseLink, rig.baseMountHost);
      hostByLink.set("base_link", rig.baseMountHost);
      hostByLink.set("tool0", rig.toolMountHost);
      for (const jNode of rig.joints) {
        hostByLink.set(jNode.childLink, jNode.mountHost);
        hostByLink.set(jNode.name, jNode.mountHost);
      }

      for (const mount of mounts) {
        const parentHost = hostByLink.get(mount.parentLink) ?? rig.toolMountHost;
        const frameGroup = new THREE.Group();
        frameGroup.name = `mount_frame_${mount.name}`;
        frameGroup.position.set(mount.originXyz[0], mount.originXyz[1], mount.originXyz[2]);
        frameGroup.quaternion.setFromEuler(
          new THREE.Euler(mount.originRpy[0], mount.originRpy[1], mount.originRpy[2], "ZYX"),
        );

        const collar = new THREE.Mesh(
          new THREE.TorusGeometry(0.014, 0.0024, 10, 22),
          mountCollarMat,
        );
        frameGroup.add(collar);
        frameGroup.add(buildFrameTriad(0.044, 0.0015));
        parentHost.add(frameGroup);
      }
    }

    function ensureGhostRig(chain: KinematicChainSpec): BuiltRobotRig {
      const archetype = resolveRigArchetype(chain);
      const nextSig =
        archetype === "amr_diff"
          ? JSON.stringify({
              id: chain.id,
              archetype: "amr_diff",
              joints: chain.joints.map((j) => [j.name, j.originXyz, j.axisXyz]),
            })
          : JSON.stringify({
              id: chain.id,
              archetype,
              skipBase: false,
              joints: chain.joints.map((j) => [j.name, j.originXyz, j.originRpy, j.axisXyz]),
              tool: chain.toolOffsetXyz ?? null,
              hasGripper: Boolean(chain.gripper),
            });
      if (currentGhostRig && currentGhostRig.signature === nextSig) {
        return currentGhostRig;
      }
      disposeChildren(ghostMountHost);
      currentGhostRig = buildIndustrialRobotRig(chain, ghostMats);
      currentGhostRig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
        }
      });
      ghostMountHost.add(currentGhostRig.root);
      return currentGhostRig;
    }

    function syncScene() {
      const p = latestPropsRef.current;
      const isAlert = Boolean(p.safeStopped || p.colliding);
      const showFrames = Boolean(p.showFrames);

      // 1. Update True SE(3) Hierarchical Robot Kinematics (O(DOF) zero-allocation joint rotation!)
      const deferGripperToFrameTree = Boolean(p.frameTree?.attachedGripperNode);
      const rig = ensureRobotRig(p.chain, deferGripperToFrameTree);
      syncCustomCadMeshes(rig, p.linkVisualMeshes, p.fetchMeshBuffer);
      syncMountFrames(rig, p.mountFrames);
      for (const jNode of rig.joints) {
        jNode.tfGroup.visible = showFrames;
      }
      rig.toolTfGroup.visible = showFrames;

      // Apply planar 2D pose transform for mobile archetypes, OR Frame Tree base transform for arms
      if ((rig.archetype === "amr_diff" || rig.archetype === "mobile_manipulator") && p.basePose2D) {
        robotMountHost.visible = true;
      } else if (p.frameTree?.armBaseTransform) {
        const armBase = p.frameTree.armBaseTransform;
        robotMountHost.visible = !p.hiddenFrameIds?.has(armBase.componentId);
        robotMountHost.position.set(
          armBase.positionM[0],
          armBase.positionM[1],
          armBase.positionM[2],
        );
        robotMountHost.quaternion.copy(mat3ToThreeQuaternion(armBase.rotation));
      } else {
        robotMountHost.visible = true;
        robotMountHost.position.set(0, 0, 0);
        robotMountHost.rotation.set(0, 0, 0);
      }

      // 1a. Synchronize live Frame Tree component nodes (grippers, cameras, LiDARs, IMUs, collision geometries)
      syncFrameTreeNodes(
        p.frameTree,
        displayedGripperM,
        showFrames,
        p.hiddenFrameIds,
        p.selectedFrameId,
      );

      // 1a-ii. Synchronize live Python SDK `machine.world` objects (`world` & `gripper-1` / `tool0` mounts)
      syncLiveWorldObjects(
        p.liveWorldObjects,
        p.chain,
        poseInitialized ? displayedJoints : p.activeJoints,
        p.frameTree,
        showFrames,
        p.hiddenFrameIds,
        p.selectedFrameId,
      );

      // Immediately apply current pose state on structural sync (smooth transitions run in renderLoop)
      applyLiveKinematicPose(1 / 60, !poseInitialized);

      // 1b. Synchronize companion limbs simultaneously (HIYELX Laocoon B8 dual-arm parity!)
      syncCompanionLimbs(p.companionLimbs, showFrames);

      // 1b. Update Translucent Ghost Target Robot (visible when enabled & pose differs from active)
      if (p.showGhost && p.ghostJoints && rig.archetype !== "amr_diff") {
        const maxDiff = p.chain.joints.reduce(
          (acc, spec) =>
            Math.max(
              acc,
              Math.abs((p.ghostJoints?.[spec.name] ?? 0) - (p.activeJoints[spec.name] ?? 0)),
            ),
          0,
        );
        if (maxDiff > 0.015) {
          const gRig = ensureGhostRig(p.chain);
          ghostMountHost.visible = true;
          for (const jNode of gRig.joints) {
            const angle = p.ghostJoints[jNode.name] ?? 0;
            jNode.spinGroup.quaternion.setFromAxisAngle(jNode.axisUnit, angle);
            jNode.tfGroup.visible = false;
          }
          gRig.toolTfGroup.visible = false;
        } else {
          ghostMountHost.visible = false;
        }
      } else {
        ghostMountHost.visible = false;
      }

      // Update Alert / Safe-Stop Visual Material State
      const activeShellMat = isAlert ? robotMats.ceramicAlert : robotMats.ceramicShell;
      const activeAccentMat = isAlert ? robotMats.accentAlert : robotMats.accentCobalt;
      for (const m of rig.shellMeshes) m.material = activeShellMat;
      for (const m of rig.accentMeshes) m.material = activeAccentMat;

      // Synchronize Articulated Parallel Gripper Jaws (already mounted in full SE(3) tool0 frame!)
      if (rig.jawLeft && rig.jawRight) {
        const maxAp = p.chain.gripper?.maxApertureM ?? 0.08;
        const clampedAp = Math.max(0, Math.min(maxAp, p.gripperApertureM));
        const halfSpread = 0.009 + (clampedAp / Math.max(0.01, maxAp)) * 0.028;
        rig.jawLeft.position.x = -halfSpread;
        rig.jawRight.position.x = halfSpread;
      }

      // 2. Workspace Reach Dome & Floor Reach Calibration Ring (hide dome for mobile rover arena)
      const reachR = Math.max(0.28, p.maxReachM * 0.85);
      domeMesh.visible = p.showDome !== false && rig.archetype !== "amr_diff";
      domeMesh.scale.setScalar(reachR);
      floorReachRing.visible = p.showReachRing !== false && rig.archetype !== "amr_diff";
      floorReachRing.scale.setScalar(reachR);
      worldAxes.visible = p.showWorldAxes !== false;

      // 3. Legacy Drop Pallet Zone (only when semantic v2 zones are not provided)
      const hasSemanticZones = Boolean(p.zones && p.zones.length > 0);
      if (p.dropZone && !hasSemanticZones) {
        dropGroup.visible = true;
        dropGroup.position.copy(
          toThree(p.dropZone[0], p.dropZone[1], Math.max(0.009, p.dropZone[2] - 0.009)),
        );
      } else {
        dropGroup.visible = false;
      }

      // 4. SE(3) Target Gizmo (Position + ZYX RPY Orientation + Reachability Tint)
      if (p.targetPos) {
        gizmoGroup.visible = true;
        gizmoGroup.position.copy(toThree(p.targetPos.x, p.targetPos.y, p.targetPos.z));
        if (p.targetRpy) {
          gizmoTriad.quaternion.setFromEuler(
            new THREE.Euler(p.targetRpy.roll, p.targetRpy.pitch, p.targetRpy.yaw, "ZYX"),
          );
        } else {
          gizmoTriad.quaternion.identity();
        }
        const ok = p.targetReachable !== false;
        gizmoOrbMat.color.set(ok ? "#f59e0b" : "#e11d48");
        gizmoOrbMat.emissive.set(ok ? "#d97706" : "#be123c");
        gizmoRingMat.color.set(ok ? "#f59e0b" : "#e11d48");
      } else {
        gizmoGroup.visible = false;
      }

      // 5. Dynamic Industrial Workcell (Conveyors, Products, Obstacles, Collision Halo)
      disposeChildren(dynamicGroup);

      for (const conv of p.conveyors ?? []) {
        const cGroup = new THREE.Group();
        const { position, lengthM, widthM, heightM, yawDeg, running } = conv.spec;
        // Support both top-surface Z (position[2] >= heightM * 0.5) and floor-anchored Z (position[2] = 0).
        const effectiveTopZ = position[2] < heightM * 0.5 ? position[2] + heightM : position[2];
        cGroup.position.copy(toThree(position[0], position[1], effectiveTopZ));
        cGroup.rotation.y = (yawDeg * Math.PI) / 180;

        // Animated scrolling polyurethane belt
        const beltTexClone = beltTexture.clone();
        beltTexClone.needsUpdate = true;
        beltTexClone.offset.x = -(conv.displacementM * 4.5);
        const beltMat = new THREE.MeshStandardMaterial({
          map: beltTexClone,
          roughness: 0.78,
          metalness: 0.08,
        });
        const beltTop = new THREE.Mesh(new THREE.BoxGeometry(lengthM, 0.022, widthM), beltMat);
        beltTop.position.y = -0.011;
        beltTop.receiveShadow = true;
        beltTop.castShadow = true;
        cGroup.add(beltTop);

        // Extruded chamfered aluminum side frames
        const railGeo = new RoundedBoxGeometry(lengthM + 0.024, 0.04, 0.014, 2, 0.003);
        const railL = new THREE.Mesh(railGeo, convFrameMat);
        railL.position.set(0, -0.014, widthM * 0.5 + 0.007);
        railL.castShadow = true;
        cGroup.add(railL);
        const railR = new THREE.Mesh(railGeo, convFrameMat);
        railR.position.set(0, -0.014, -(widthM * 0.5 + 0.007));
        railR.castShadow = true;
        cGroup.add(railR);

        // Industrial optical photo-eye sensor brackets mounted at pick zone midpoint
        const sensorGeo = new THREE.BoxGeometry(0.016, 0.026, 0.016);
        for (const zSign of [-1, 1] as const) {
          const sensor = new THREE.Mesh(sensorGeo, convSensorMat);
          sensor.position.set(0, 0.014, zSign * (widthM * 0.5 + 0.01));
          cGroup.add(sensor);
        }

        // Status LED Bar on outer conveyor rail
        const ledStrip = new THREE.Mesh(
          new THREE.BoxGeometry(lengthM * 0.36, 0.0055, 0.004),
          running ? convLedRunMat : convLedIdleMat,
        );
        ledStrip.position.set(0, -0.012, widthM * 0.5 + 0.015);
        cGroup.add(ledStrip);

        // Brushed steel rotating end rollers
        const rollerGeo = new THREE.CylinderGeometry(0.018, 0.018, widthM + 0.008, 20);
        for (const sign of [-1, 1] as const) {
          const roller = new THREE.Mesh(rollerGeo, convRollerMat);
          roller.rotation.x = Math.PI / 2;
          roller.position.set(sign * (lengthM * 0.5), -0.012, 0);
          roller.rotation.z = -(conv.displacementM / 0.018);
          roller.castShadow = true;
          cGroup.add(roller);
        }

        // Steel support legs + floor leveling feet
        const legH = Math.max(0.03, heightM - 0.022);
        const legGeo = new THREE.CylinderGeometry(0.01, 0.011, legH, 12);
        const footGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.008, 14);
        for (const lx of [-lengthM * 0.42, lengthM * 0.42]) {
          for (const lz of [-widthM * 0.44, widthM * 0.44]) {
            const leg = new THREE.Mesh(legGeo, convLegMat);
            leg.position.set(lx, -0.02 - legH * 0.5, lz);
            leg.castShadow = true;
            cGroup.add(leg);

            const foot = new THREE.Mesh(footGeo, convSensorMat);
            foot.position.set(lx, -heightM + 0.004, lz);
            cGroup.add(foot);
          }
        }

        dynamicGroup.add(cGroup);
      }

      // Dynamic 3D Workpieces (Chamfered Cubes, Rectangular Prisms, Turned Cylinders, Glossy Spheres)
      for (const wp of p.workpieces ?? []) {
        const isSel = wp.spec.id === p.selectedWorkpieceId;
        const s = wp.spec.sizeM;
        const bx = wp.spec.sizeXyz?.[0] ?? s;
        const by = wp.spec.sizeXyz?.[1] ?? s;
        const bz = wp.spec.sizeXyz?.[2] ?? s;
        const geom =
          wp.spec.shape === "cylinder"
            ? new THREE.CylinderGeometry(s * 0.44, s * 0.44, bz, 28)
            : wp.spec.shape === "sphere"
              ? new THREE.SphereGeometry(s * 0.5, 28, 20)
              : wp.spec.shape === "box" && wp.spec.sizeXyz
                ? new RoundedBoxGeometry(bx, bz, by, 3, Math.min(bx, by, bz) * 0.14)
                : new RoundedBoxGeometry(s, s, s, 3, s * 0.14);
        const mat = new THREE.MeshPhysicalMaterial({
          color: wp.spec.color,
          roughness: wp.spec.shape === "cylinder" ? 0.24 : 0.34,
          metalness: wp.spec.shape === "cylinder" ? 0.62 : 0.14,
          clearcoat: 0.35,
          emissive: wp.inContact ? "#f59e0b" : isSel || wp.grasped ? wp.spec.color : "#000000",
          emissiveIntensity: wp.inContact ? 0.32 : wp.grasped ? 0.26 : isSel ? 0.14 : 0,
        });
        const posThree = toThree(wp.worldPos[0], wp.worldPos[1], wp.worldPos[2]);
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.copy(posThree);
        if (wp.worldQuatWxyz) {
          mesh.quaternion.copy(toThreeQuaternion(wp.worldQuatWxyz));
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        dynamicGroup.add(mesh);

        // Live 3D velocity vector indicator for moving parts
        const speedMag = Math.hypot(wp.worldVel[0], wp.worldVel[1], wp.worldVel[2]);
        if (speedMag > 0.01 && !wp.grasped) {
          const arrowLen = Math.min(0.14, 0.032 + speedMag * 0.26);
          const vEnd = toThree(
            wp.worldPos[0] + (wp.worldVel[0] / speedMag) * arrowLen,
            wp.worldPos[1] + (wp.worldVel[1] / speedMag) * arrowLen,
            wp.worldPos[2] + (wp.worldVel[2] / speedMag) * arrowLen,
          );
          const shaft = new THREE.Mesh(
            new THREE.CylinderGeometry(0.0022, 0.0022, 1, 8),
            velArrowMat,
          );
          orientObjectAlongVector(shaft, posThree, vEnd);
          dynamicGroup.add(shaft);
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0048, 10, 10), velArrowMat);
          tip.position.copy(vEnd);
          dynamicGroup.add(tip);
        }

        if (isSel) {
          const halo = new THREE.Mesh(new THREE.RingGeometry(s * 0.72, s * 0.86, 28), haloMat);
          halo.rotation.x = -Math.PI / 2;
          halo.position.copy(toThree(wp.worldPos[0], wp.worldPos[1], wp.worldPos[2] - bz * 0.48));
          dynamicGroup.add(halo);
        }
      }

      // Semantic Colored Working Environment Zones (Place / Pick / Waypoint / Inspect / Keep-Out)
      for (const zone of p.zones ?? []) {
        const zGroup = new THREE.Group();
        const [zx, zy, zz] = zone.position;
        const [zw, zd, zh] = zone.sizeXyz;
        zGroup.position.copy(toThree(zx, zy, Math.max(0.005, zz)));
        zGroup.rotation.y = ((zone.yawDeg ?? 0) * Math.PI) / 180;

        const isKeepOut = zone.kind === "keep_out";
        const padMat = new THREE.MeshStandardMaterial({
          color: zone.color,
          roughness: 0.45,
          metalness: 0.18,
          transparent: true,
          opacity: isKeepOut ? 0.2 : 0.28,
        });
        const rimMat = new THREE.MeshBasicMaterial({
          color: zone.color,
          side: THREE.DoubleSide,
        });

        if (isKeepOut) {
          const volH = Math.max(0.18, zh);
          const volGeo =
            zone.shape === "circle"
              ? new THREE.CylinderGeometry(zw * 0.5, zw * 0.5, volH, 28)
              : new THREE.BoxGeometry(zw, volH, zd);
          const volMesh = new THREE.Mesh(volGeo, padMat);
          volMesh.position.y = volH * 0.5;
          zGroup.add(volMesh);

          const wireMesh = new THREE.Mesh(
            volGeo.clone(),
            new THREE.MeshBasicMaterial({
              color: zone.color,
              wireframe: true,
              transparent: true,
              opacity: 0.48,
            }),
          );
          wireMesh.position.y = volH * 0.5;
          zGroup.add(wireMesh);
        } else if (zone.shape === "circle") {
          const r = Math.max(0.03, zw * 0.5);
          const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.008, 32), padMat);
          disc.receiveShadow = true;
          zGroup.add(disc);
          const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.84, r, 36), rimMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.005;
          zGroup.add(ring);
        } else {
          // Precision colored workcell pad with dark base plate and corner markers
          const deck = new THREE.Mesh(
            new RoundedBoxGeometry(zw, 0.01, zd, 2, 0.002),
            new THREE.MeshStandardMaterial({ color: "#e2e8f0", roughness: 0.4, metalness: 0.45 }),
          );
          deck.position.y = -0.004;
          deck.receiveShadow = true;
          zGroup.add(deck);

          const inner = new THREE.Mesh(new THREE.BoxGeometry(zw * 0.88, 0.004, zd * 0.88), padMat);
          inner.position.y = 0.003;
          inner.receiveShadow = true;
          zGroup.add(inner);

          const borderH = 0.005;
          const borderT = 0.008;
          const edges: readonly [number, number, number, number][] = [
            [0, zd * 0.5 - borderT * 0.5, zw, borderT],
            [0, -(zd * 0.5 - borderT * 0.5), zw, borderT],
            [zw * 0.5 - borderT * 0.5, 0, borderT, zd],
            [-(zw * 0.5 - borderT * 0.5), 0, borderT, zd],
          ];
          for (const [ex, ez, ew, ed] of edges) {
            const bar = new THREE.Mesh(new THREE.BoxGeometry(ew, borderH, ed), rimMat);
            bar.position.set(ex, 0.004, ez);
            zGroup.add(bar);
          }

          const reticleR = Math.min(zw, zd) * 0.28;
          const reticle = new THREE.Mesh(
            new THREE.RingGeometry(reticleR * 0.78, reticleR, 28),
            rimMat,
          );
          reticle.rotation.x = -Math.PI / 2;
          reticle.position.y = 0.006;
          zGroup.add(reticle);
        }

        dynamicGroup.add(zGroup);
      }

      // Multi-Shape Translucent Industrial Safety Obstacles (Sphere / Cube / Box Prism / Cylinder)
      if (p.showObstacles !== false) {
        const marginM =
          p.safetyMarginMm && p.safetyMarginMm > 0 ? Math.min(0.12, p.safetyMarginMm / 1000) : 0;
        const marginMat =
          marginM > 0
            ? new THREE.MeshBasicMaterial({
                color: "#f59e0b",
                wireframe: true,
                transparent: true,
                opacity: 0.24,
              })
            : null;
        for (const obs of p.obstacles ?? []) {
          const shape = obs.shape ?? "sphere";
          const pos = toThree(obs.x, obs.y, obs.z);
          const yawRad = ((obs.yawDeg ?? 0) * Math.PI) / 180;
          const fillMat = obs.color
            ? new THREE.MeshPhysicalMaterial({
                color: obs.color,
                roughness: 0.26,
                metalness: 0.08,
                transparent: true,
                opacity: 0.34,
              })
            : obsMat;
          const edgeMat = obs.color
            ? new THREE.MeshBasicMaterial({
                color: obs.color,
                wireframe: true,
                transparent: true,
                opacity: 0.44,
              })
            : obsWireMat;

          if (shape === "box" || shape === "cube") {
            const wx = shape === "cube" ? obs.sizeM : (obs.sizeXyz?.[0] ?? obs.sizeM);
            const dy = shape === "cube" ? obs.sizeM : (obs.sizeXyz?.[1] ?? obs.sizeM);
            const hz = shape === "cube" ? obs.sizeM : (obs.sizeXyz?.[2] ?? obs.sizeM);
            // Note: robotics (X, Y, Z) maps to Three.js (X, Z, Y) sizes!
            const boxGeo = new THREE.BoxGeometry(wx, hz, dy);
            const body = new THREE.Mesh(boxGeo, fillMat);
            body.position.copy(pos);
            body.rotation.y = yawRad;
            body.castShadow = true;
            dynamicGroup.add(body);

            const wire = new THREE.Mesh(new THREE.BoxGeometry(wx * 1.015, hz * 1.015, dy * 1.015), edgeMat);
            wire.position.copy(pos);
            wire.rotation.y = yawRad;
            dynamicGroup.add(wire);

            if (marginMat && marginM > 0) {
              const halo = new THREE.Mesh(
                new THREE.BoxGeometry(wx + marginM * 2, hz + marginM * 2, dy + marginM * 2),
                marginMat,
              );
              halo.position.copy(pos);
              halo.rotation.y = yawRad;
              dynamicGroup.add(halo);
            }
          } else if (shape === "cylinder") {
            const radius = (obs.sizeXyz?.[0] ?? obs.sizeM) * 0.5;
            const height = obs.sizeXyz?.[2] ?? obs.sizeM;
            const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 28), fillMat);
            cyl.position.copy(pos);
            cyl.castShadow = true;
            dynamicGroup.add(cyl);

            const wire = new THREE.Mesh(
              new THREE.CylinderGeometry(radius * 1.02, radius * 1.02, height * 1.01, 16),
              edgeMat,
            );
            wire.position.copy(pos);
            dynamicGroup.add(wire);

            if (marginMat && marginM > 0) {
              const halo = new THREE.Mesh(
                new THREE.CylinderGeometry(radius + marginM, radius + marginM, height + marginM * 2, 16),
                marginMat,
              );
              halo.position.copy(pos);
              dynamicGroup.add(halo);
            }
          } else {
            const r = obs.sizeM * 0.55;
            const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), fillMat);
            sphere.position.copy(pos);
            sphere.castShadow = true;
            dynamicGroup.add(sphere);

            const cage = new THREE.Mesh(new THREE.SphereGeometry(r * 1.03, 14, 10), edgeMat);
            cage.position.copy(pos);
            dynamicGroup.add(cage);

            const equator = new THREE.Mesh(
              new THREE.TorusGeometry(r * 1.05, 0.0018, 8, 28),
              edgeMat,
            );
            equator.rotation.x = Math.PI / 2;
            equator.position.copy(pos);
            dynamicGroup.add(equator);

            if (marginMat && marginM > 0) {
              const halo = new THREE.Mesh(new THREE.SphereGeometry(r + marginM, 14, 10), marginMat);
              halo.position.copy(pos);
              dynamicGroup.add(halo);
            }
          }
        }
      }

      // Live 3D Collision Violation Halo
      if (p.collisionPoint) {
        const colPos = toThree(p.collisionPoint[0], p.collisionPoint[1], p.collisionPoint[2]);
        const colOrb = new THREE.Mesh(
          new THREE.SphereGeometry(0.022, 18, 14),
          robotMats.accentAlert,
        );
        colOrb.position.copy(colPos);
        dynamicGroup.add(colOrb);
        const colRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.048, 0.0038, 12, 28),
          robotMats.accentAlert,
        );
        colRing.position.copy(colPos);
        colRing.rotation.x = Math.PI / 2;
        dynamicGroup.add(colRing);
      }

      // 6. Velocity-Graded 3D Planned Trajectory Tube + Waypoint Keyframe Rings
      disposeChildren(pathGroup);

      if (p.showTrail !== false) {
        const curvePts: THREE.Vector3[] = [];
        const ptColors: THREE.Color[] = [];

        if (p.planned && p.planned.points.length >= 2) {
          const colorMode = p.trajectoryColorMode ?? "action";
          const maxVelRef = Math.max(0.2, p.planned.maxVelocityRadS);
          const maxEffortRef = Math.max(0.5, p.planned.maxTorqueNm);
          const stride = Math.max(1, Math.floor(p.planned.points.length / 80));
          for (let i = 0; i < p.planned.points.length; i += stride) {
            const pt = p.planned.points[i]!;
            if (rig.archetype === "amr_diff" && pt.basePose2D) {
              curvePts.push(toThree(pt.basePose2D.x, pt.basePose2D.y, 0.02));
            } else {
              const qMap: Record<string, number> = {};
              for (let k = 0; k < p.planned.jointNames.length; k += 1) {
                qMap[p.planned.jointNames[k]!] = pt.positions[k] ?? 0;
              }
              const fk = solveFk(p.chain, qMap);
              curvePts.push(toThree(fk.x, fk.y, fk.z));
            }

            let colorHex = "#2563eb";
            if (colorMode === "risk") {
              const effClearMm = Math.min(pt.minClearanceMm, pt.obstacleClearanceMm ?? 500);
              const peakTrq = pt.torquesNm.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
              const trqRatio = peakTrq / maxEffortRef;
              if (effClearMm < 15 || pt.conditionNumber >= 28 || trqRatio >= 0.92) {
                colorHex = "#e11d48"; // High risk / violation
              } else if (effClearMm < 35 || pt.conditionNumber >= 15 || trqRatio >= 0.72) {
                colorHex = "#f59e0b"; // Caution margin
              } else {
                colorHex = "#10b981"; // Nominal safe envelope
              }
            } else if (colorMode === "speed") {
              const peakVel = pt.velocities.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
              const velRatio = Math.min(1, peakVel / maxVelRef);
              colorHex =
                velRatio > 0.72 ? "#7c3aed" : velRatio > 0.32 ? "#2563eb" : "#0ea5e9";
            } else {
              colorHex =
                pt.stepAction === "grasp"
                  ? "#f59e0b"
                  : pt.stepAction === "release"
                    ? "#10b981"
                    : pt.graspedObjectId
                      ? "#0ea5e9"
                      : "#2563eb";
            }
            ptColors.push(new THREE.Color(colorHex));
          }
        } else if (p.trailPoints && p.trailPoints.length >= 2) {
          for (const tp of p.trailPoints) {
            curvePts.push(toThree(tp[0], tp[1], tp[2]));
          }
        }

        if (curvePts.length >= 2) {
          const curve = new THREE.CatmullRomCurve3(curvePts);
          const tubularSegments = Math.min(110, curvePts.length * 2);
          const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, 0.0042, 10, false);

          if (p.planned && ptColors.length >= 2) {
            const posAttr = tubeGeo.attributes.position;
            if (posAttr) {
              const colors = new Float32Array(posAttr.count * 3);
              const ringVerts = 11; // radialSegments + 1
              for (let v = 0; v < posAttr.count; v += 1) {
                const segIdx = Math.min(tubularSegments, Math.floor(v / ringVerts));
                const u = segIdx / Math.max(1, tubularSegments);
                const colorIdx = Math.min(ptColors.length - 1, Math.floor(u * (ptColors.length - 1)));
                const c = ptColors[colorIdx]!;
                colors[v * 3] = c.r;
                colors[v * 3 + 1] = c.g;
                colors[v * 3 + 2] = c.b;
              }
              tubeGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
            }
            pathGroup.add(new THREE.Mesh(tubeGeo, tubePlanMat));
          } else {
            pathGroup.add(new THREE.Mesh(tubeGeo, tubeTrailMat));
          }
        }

        for (const step of p.steps ?? []) {
          const color =
            step.action === "grasp"
              ? "#f59e0b"
              : step.action === "release"
                ? "#10b981"
                : step.id === p.selectedStepId
                  ? "#2563eb"
                  : "#475569";
          const isSelStep = step.id === p.selectedStepId;
          const pos =
            rig.archetype === "amr_diff" && step.basePose2D
              ? toThree(step.basePose2D.x, step.basePose2D.y, 0.024)
              : (() => {
                  const fk = solveFk(p.chain, step.joints);
                  return toThree(fk.x, fk.y, fk.z);
                })();

          const marker = new THREE.Mesh(
            new THREE.SphereGeometry(isSelStep ? 0.0105 : 0.007, 16, 16),
            new THREE.MeshBasicMaterial({ color }),
          );
          marker.position.copy(pos);
          pathGroup.add(marker);

          if (isSelStep) {
            const ring = new THREE.Mesh(
              new THREE.TorusGeometry(0.019, 0.0018, 8, 24),
              new THREE.MeshBasicMaterial({ color }),
            );
            ring.rotation.x = Math.PI / 2;
            ring.position.copy(pos);
            pathGroup.add(ring);
          }
        }
      }

      // Render 3D Contact Force Vectors from HIYELX Forge (MuJoCo) when enabled
      if (p.showContactForces && p.contacts && p.contacts.length > 0) {
        const upAxis = new THREE.Vector3(0, 1, 0);
        for (const contact of p.contacts) {
          const origin = toThree(
            contact.positionXyz[0],
            contact.positionXyz[1],
            contact.positionXyz[2],
          );
          const normal = toThree(
            contact.normalXyz[0],
            contact.normalXyz[1],
            contact.normalXyz[2],
          );
          if (normal.lengthSq() < 1e-8) continue;
          normal.normalize();

          const arrowLen = Math.min(0.22, 0.04 + contact.normalForceN * 0.006);
          const color = contact.normalForceN > 15 ? "#e11d48" : "#f59e0b";
          const mat = new THREE.MeshBasicMaterial({ color });

          const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 12, 12), mat);
          dot.position.copy(origin);
          pathGroup.add(dot);

          const shaft = new THREE.Mesh(
            new THREE.CylinderGeometry(0.0022, 0.0022, arrowLen, 8),
            mat,
          );
          const q = new THREE.Quaternion().setFromUnitVectors(upAxis, normal);
          shaft.quaternion.copy(q);
          shaft.position.copy(origin).addScaledVector(normal, arrowLen * 0.5);
          pathGroup.add(shaft);

          const tip = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.016, 10), mat);
          tip.quaternion.copy(q);
          tip.position.copy(origin).addScaledVector(normal, arrowLen + 0.008);
          pathGroup.add(tip);
        }
      }
    }

    engineRef.current = {
      scene,
      camera,
      renderer,
      controls,
      syncScene,
      applyCamera,
    };

    const initialProps = latestPropsRef.current;
    const initialCameraKey = `${initialProps.cameraPreset}|${initialProps.maxReachM.toFixed(3)}|${initialProps.orbitYawOffsetDeg ?? 0}|${initialProps.cameraResetTick ?? 0}`;
    if (savedCameraViewRef.current) {
      const [px, py, pz] = savedCameraViewRef.current.pos;
      const [tx, ty, tz] = savedCameraViewRef.current.target;
      camera.position.set(px, py, pz);
      controls.target.set(tx, ty, tz);
      controls.update();
      lastAppliedCameraKeyRef.current = initialCameraKey;
    } else {
      applyCamera(
        initialProps.cameraPreset,
        initialProps.maxReachM,
        initialProps.orbitYawOffsetDeg ?? 0,
      );
      lastAppliedCameraKeyRef.current = initialCameraKey;
    }
    syncScene();

    let rafId = 0;
    let prevFrameMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const renderLoop = (nowMs?: number) => {
      rafId = window.requestAnimationFrame(renderLoop);
      const t = nowMs ?? (typeof performance !== "undefined" ? performance.now() : Date.now());
      const dtSec = Math.min(0.05, Math.max(0.001, (t - prevFrameMs) / 1000));
      prevFrameMs = t;
      applyLiveKinematicPose(dtSec, false);
      controls.update();
      renderer.render(scene, camera);
    };
    renderLoop();

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const w = container.clientWidth || 800;
            const h = container.clientHeight || 520;
            camera.aspect = w / Math.max(1, h);
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      disposed = true;
      savedCameraViewRef.current = {
        pos: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
      };
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      disposeChildren(robotMountHost);
      disposeChildren(frameTreeHost);
      disposeChildren(liveWorldObjectsHost);
      disposeChildren(companionMountHost);
      companionRigs.clear();
      disposeChildren(ghostMountHost);
      disposeChildren(dynamicGroup);
      disposeChildren(pathGroup);
      liveTrailGeom.dispose();
      liveTrailMat.dispose();
      frameGripperMat.dispose();
      frameGeometryFillMat.dispose();
      frameGeometryWireMat.dispose();
      frameSelectedRingMat.dispose();
      for (const mat of sharedMaterials) {
        mat.dispose();
      }
      envRenderTarget?.dispose();
      controls.dispose();
      beltTexture.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isJsdom, isLight]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.controls.autoRotate = Boolean(props.autoRotate);
    engine.controls.autoRotateSpeed = props.autoRotateSpeed ?? 1.0;
  }, [props.autoRotate, props.autoRotateSpeed]);

  useEffect(() => {
    engineRef.current?.syncScene();
  }, [
    props.chain,
    props.maxReachM,
    props.companionLimbs,
    props.ghostJoints,
    props.showGhost,
    props.safeStopped,
    props.colliding,
    props.showDome,
    props.showTrail,
    props.showObstacles,
    props.showFrames,
    props.trajectoryColorMode,
    props.conveyors,
    props.workpieces,
    props.obstacles,
    props.safetyMarginMm,
    props.zones,
    props.dropZone,
    props.planned,
    props.steps,
    props.selectedStepId,
    props.trailPoints,
    props.targetReachable,
    props.selectedWorkpieceId,
    props.collisionPoint,
    props.contacts,
    props.showContactForces,
    props.linkVisualMeshes,
    props.mountFrames,
    props.frameTree,
    props.liveWorldObjects,
    props.hiddenFrameIds,
    props.selectedFrameId,
    props.fetchMeshBuffer,
    props.showWorldAxes,
    props.showReachRing,
  ]);

  useEffect(() => {
    const nextCameraKey = `${props.cameraPreset}|${props.maxReachM.toFixed(3)}|${props.orbitYawOffsetDeg ?? 0}|${props.cameraResetTick ?? 0}`;
    if (lastAppliedCameraKeyRef.current === nextCameraKey) return;
    lastAppliedCameraKeyRef.current = nextCameraKey;
    savedCameraViewRef.current = null;
    engineRef.current?.applyCamera(
      props.cameraPreset,
      props.maxReachM,
      props.orbitYawOffsetDeg ?? 0,
    );
  }, [props.cameraPreset, props.maxReachM, props.orbitYawOffsetDeg, props.cameraResetTick]);

  if (isJsdom) {
    const meshCount = Object.keys(props.linkVisualMeshes ?? {}).length;
    const mountCount = (props.mountFrames ?? []).length;
    const companionCount = (props.companionLimbs ?? []).length;
    const zoneCount = (props.zones ?? []).length;
    const frameNodeCount = (props.frameTree?.nodes ?? []).length;
    const visibleWorldObjCount = (props.liveWorldObjects ?? []).filter(
      (obj) =>
        !props.hiddenFrameIds?.has(obj.id) &&
        (obj.parent === "world" || !props.hiddenFrameIds?.has(obj.parent)),
    ).length;
    const arch = resolveRigArchetype(props.chain);
    return (
      <div
        role="img"
        aria-label={props.ariaLabel}
        data-stage-theme={stageThemeAttr}
        className={`flex h-full ${isCompact ? "" : "min-h-[360px]"} w-full flex-1 items-center justify-center font-mono text-xs ${
          isLight ? "bg-[#f4f6f9] text-slate-600" : "bg-[#0b0f17] text-slate-300"
        }`}
      >
        HIYELX Robotics 3D Stage · {arch} · {props.chain.joints.length}-DOF ·{" "}
        {(props.conveyors ?? []).length} conveyor(s) · {(props.workpieces ?? []).length} part(s)
        {zoneCount > 0 ? ` · ${zoneCount} zone(s)` : ""}
        {frameNodeCount > 0 ? ` · ${frameNodeCount} frame(s)` : ""}
        {visibleWorldObjCount > 0 ? ` · ${visibleWorldObjCount} world object(s)` : ""}
        {companionCount > 0 ? ` · +${companionCount} companion limb(s)` : ""}
        {meshCount > 0 ? ` · ${meshCount} CAD mesh(es)` : ""}
        {mountCount > 0 ? ` · ${mountCount} mount(s)` : ""}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={props.ariaLabel}
      data-stage-theme={stageThemeAttr}
      className={`h-full ${isCompact ? "" : "min-h-[360px]"} w-full flex-1 cursor-grab active:cursor-grabbing ${
        isLight ? "bg-[#f4f6f9]" : "bg-[#0b0f17]"
      }`}
    />
  );
}
