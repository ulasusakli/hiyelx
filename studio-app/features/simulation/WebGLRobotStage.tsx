import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  solveFk,
  type JointPositions,
  type KinematicChainSpec,
  type MotionTaskStep,
  type PlannedTrajectory,
} from "@hiyelx/kinematics-engine";
import type {
  EvaluatedConveyorState,
  EvaluatedWorkpieceState,
  SimObstacleSpec,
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

export interface WebGLRobotStageProps {
  readonly ariaLabel: string;
  readonly chain: KinematicChainSpec;
  readonly maxReachM: number;
  readonly activeJoints: JointPositions;
  readonly ghostJoints?: JointPositions | null;
  readonly showGhost?: boolean;
  readonly gripperApertureM: number;
  readonly cameraPreset: StageCameraPreset;
  readonly orbitYawOffsetDeg?: number;
  readonly safeStopped?: boolean;
  readonly colliding?: boolean;
  readonly showDome?: boolean;
  readonly showTrail?: boolean;
  readonly showObstacles?: boolean;
  readonly showFrames?: boolean;
  readonly trajectoryColorMode?: TrajectoryColorMode;
  readonly conveyors?: readonly EvaluatedConveyorState[];
  readonly workpieces?: readonly EvaluatedWorkpieceState[];
  readonly obstacles?: readonly SimObstacleSpec[];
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
  /** Capability-authenticated mesh fetcher for `/api/v1/library/mesh/...` URLs. */
  readonly fetchMeshBuffer?: (meshPath: string) => Promise<ArrayBuffer>;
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

/**
 * Constructs a true URDF-style SE(3) hierarchical Three.js robot assembly in native
 * Z-up robotics coordinates. Every joint rotates cleanly around its exact local axisXyz,
 * links span mathematically from joint i to joint i+1 without shearing, and the ISO-9409
 * parallel gripper / camera pod inherits full 6-DOF end-effector orientation.
 */
function buildIndustrialRobotRig(
  chain: KinematicChainSpec,
  mats: RobotMaterialPalette,
): BuiltRobotRig {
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
  const isOpticalGimbal = !chain.gripper && chain.joints.length === 2;

  // 1. Machined Base Pedestal bolted to floor (z = 0 up to Joint 0 origin)
  const firstOrigin = chain.joints[0]?.originXyz ?? ([0, 0, 0.12] as const);
  const pedestalH = Math.max(0.04, firstOrigin[2]);
  const baseScale = isOpticalGimbal ? 0.72 : 1.0;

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
    const radiusScale = Math.max(0.55, 1.0 - i * 0.095);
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
      // Dedicated CNC Aluminum U-Yoke Fork for 2-Axis Optical Gimbal (Pan -> Tilt)
      const yokeWidth = 0.096;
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
      // Compact Tilt Cradle Shaft inside U-Yoke
      const cradleShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.086, 20),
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

  if (chain.gripper) {
    // ISO-9409 stainless tool flange (sits behind TCP so TCP z=0 is right between fingertips!)
    const isoFlange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.023, 0.025, 0.012, 24),
      mats.brushedTitanium,
    );
    isoFlange.rotation.x = Math.PI / 2;
    isoFlange.position.z = -0.056;
    isoFlange.castShadow = true;
    toolGroup.add(isoFlange);

    const flangeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.0235, 0.0026, 10, 24),
      mats.accentCobalt,
    );
    flangeRing.position.z = -0.05;
    toolGroup.add(flangeRing);
    accentMeshes.push(flangeRing);

    // Chamfered electric parallel gripper actuator housing
    const body = new THREE.Mesh(
      new RoundedBoxGeometry(0.088, 0.032, 0.024, 3, 0.005),
      mats.ceramicShell,
    );
    body.position.z = -0.038;
    body.castShadow = true;
    toolGroup.add(body);
    shellMeshes.push(body);

    // Linear guide rail on front face of gripper body
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(0.082, 0.014, 0.007),
      mats.brushedTitanium,
    );
    rail.position.z = -0.024;
    toolGroup.add(rail);

    const buildFinger = (sign: -1 | 1): THREE.Group => {
      const fg = new THREE.Group();
      // Carriage base
      const carriage = new THREE.Mesh(
        new RoundedBoxGeometry(0.014, 0.02, 0.014, 2, 0.0025),
        mats.darkGraphite,
      );
      carriage.position.set(0, 0, -0.017);
      carriage.castShadow = true;
      fg.add(carriage);

      // Tapered aluminum finger extending forward to TCP (z = 0 -> +0.012)
      const finger = new THREE.Mesh(
        new RoundedBoxGeometry(0.009, 0.016, 0.038, 2, 0.002),
        mats.brushedTitanium,
      );
      finger.position.set(0, 0, 0.002);
      finger.castShadow = true;
      fg.add(finger);

      // Inner high-friction rubber grip pad facing the workpiece
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(0.0032, 0.015, 0.024),
        mats.rubberPad,
      );
      pad.position.set(-sign * 0.0052, 0, 0.008);
      fg.add(pad);

      return fg;
    };

    jawLeft = buildFinger(-1);
    jawLeft.position.x = -0.024;
    toolGroup.add(jawLeft);

    jawRight = buildFinger(1);
    jawRight.position.x = 0.024;
    toolGroup.add(jawRight);
  } else {
    // HIYELX Optical RGB-D Inspection Camera Pod (for 2-axis gimbals / sensor rigs)
    const camBody = new THREE.Mesh(
      new RoundedBoxGeometry(0.068, 0.044, 0.046, 3, 0.006),
      mats.darkGraphite,
    );
    camBody.position.z = -0.018;
    camBody.castShadow = true;
    toolGroup.add(camBody);

    const lensBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.018, 0.018, 24),
      mats.brushedTitanium,
    );
    lensBarrel.rotation.x = Math.PI / 2;
    lensBarrel.position.z = 0.012;
    toolGroup.add(lensBarrel);

    const lensGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.004, 24),
      mats.cameraGlass,
    );
    lensGlass.rotation.x = Math.PI / 2;
    lensGlass.position.z = 0.021;
    toolGroup.add(lensGlass);

    const camLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.0032, 10, 10),
      mats.statusLedGreen,
    );
    camLed.position.set(0.022, 0.012, 0.006);
    toolGroup.add(camLed);
  }

  return {
    signature: JSON.stringify({
      id: chain.id,
      joints: chain.joints.map((j) => [j.name, j.originXyz, j.originRpy, j.axisXyz]),
      tool: chain.toolOffsetXyz ?? null,
      hasGripper: Boolean(chain.gripper),
    }),
    baseLink: chain.baseLink,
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
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 520);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#ecf1f7");
    scene.fog = new THREE.Fog("#ecf1f7", 3.8, 10.5);

    // Offline Procedural HDR Studio IBL (RoomEnvironment) — makes metallic & ceramic PBR pop!
    let envRenderTarget: THREE.WebGLRenderTarget | null = null;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRenderTarget.texture;
      scene.environmentIntensity = 0.72;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      // Fallback cleanly to directional 3-point lighting if PMREM is unavailable
    }

    const camera = new THREE.PerspectiveCamera(
      38,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 520),
      0.02,
      30,
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.488;
    controls.minDistance = 0.32;
    controls.maxDistance = 4.2;

    // 3-Point Architectural Robotics Studio Lighting
    const hemi = new THREE.HemisphereLight("#ffffff", "#cbd5e1", 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight("#fffaf4", 1.75);
    keyLight.position.set(1.75, 3.1, 2.1);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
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

    const fillLight = new THREE.DirectionalLight("#dbeafe", 0.65);
    fillLight.position.set(-2.1, 1.55, -1.65);
    scene.add(fillLight);

    // Matte Architectural Workcell Floor + Dual-Scale Precision Grid
    const floorMat = new THREE.MeshStandardMaterial({
      color: "#f4f7fb",
      roughness: 0.9,
      metalness: 0.02,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const gridFine = new THREE.GridHelper(3.6, 36, "#cbd5e1", "#e2e8f0");
    gridFine.position.y = 0.0006;
    scene.add(gridFine);

    const gridMajor = new THREE.GridHelper(3.6, 6, "#94a3b8", "#cbd5e1");
    gridMajor.position.y = 0.0011;
    scene.add(gridMajor);

    // Floor Workcell Footprint Ring
    const floorReachRing = new THREE.Mesh(
      new THREE.RingGeometry(0.985, 1.0, 64),
      new THREE.MeshBasicMaterial({
        color: "#2563eb",
        transparent: true,
        opacity: 0.22,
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
    worldZUpRoot.add(worldAxes);

    // HIYELX Robotics Signature PBR Material Palette
    const robotMats: RobotMaterialPalette = {
      ceramicShell: new THREE.MeshPhysicalMaterial({
        color: "#f4f6f9",
        roughness: 0.22,
        metalness: 0.14,
        clearcoat: 0.55,
        clearcoatRoughness: 0.16,
      }),
      ceramicAlert: new THREE.MeshPhysicalMaterial({
        color: "#fda4af",
        roughness: 0.28,
        metalness: 0.18,
        clearcoat: 0.35,
      }),
      darkGraphite: new THREE.MeshPhysicalMaterial({
        color: "#1e293b",
        roughness: 0.34,
        metalness: 0.72,
        clearcoat: 0.2,
      }),
      brushedTitanium: new THREE.MeshStandardMaterial({
        color: "#cbd5e1",
        roughness: 0.24,
        metalness: 0.86,
      }),
      accentCobalt: new THREE.MeshStandardMaterial({
        color: "#2563eb",
        emissive: "#1d4ed8",
        emissiveIntensity: 0.32,
        roughness: 0.22,
        metalness: 0.42,
      }),
      accentAlert: new THREE.MeshStandardMaterial({
        color: "#e11d48",
        emissive: "#be123c",
        emissiveIntensity: 0.52,
        roughness: 0.24,
        metalness: 0.38,
      }),
      rubberPad: new THREE.MeshStandardMaterial({
        color: "#0f172a",
        roughness: 0.92,
        metalness: 0.02,
      }),
      cameraGlass: new THREE.MeshPhysicalMaterial({
        color: "#0ea5e9",
        roughness: 0.06,
        metalness: 0.15,
        clearcoat: 1.0,
      }),
      statusLedGreen: new THREE.MeshBasicMaterial({ color: "#10b981" }),
    };

    const robotMountHost = new THREE.Group();
    worldZUpRoot.add(robotMountHost);
    let currentRig: BuiltRobotRig | null = null;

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

    // Translucent Workspace Reach Dome
    const domeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshBasicMaterial({
        color: "#2563eb",
        transparent: true,
        opacity: 0.05,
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

    function ensureRobotRig(chain: KinematicChainSpec): BuiltRobotRig {
      const nextSig = JSON.stringify({
        id: chain.id,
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
      currentRig = buildIndustrialRobotRig(chain, robotMats);
      robotMountHost.add(currentRig.root);
      return currentRig;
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
      const nextSig = JSON.stringify({
        id: chain.id,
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
      const rig = ensureRobotRig(p.chain);
      syncCustomCadMeshes(rig, p.linkVisualMeshes, p.fetchMeshBuffer);
      syncMountFrames(rig, p.mountFrames);
      for (const jNode of rig.joints) {
        const angle = p.activeJoints[jNode.name] ?? 0;
        jNode.spinGroup.quaternion.setFromAxisAngle(jNode.axisUnit, angle);
        jNode.tfGroup.visible = showFrames;
      }
      rig.toolTfGroup.visible = showFrames;

      // 1b. Update Translucent Ghost Target Robot (visible when enabled & pose differs from active)
      if (p.showGhost && p.ghostJoints) {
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

      // 2. Workspace Reach Dome & Floor Reach Calibration Ring
      const reachR = Math.max(0.28, p.maxReachM * 0.85);
      domeMesh.visible = p.showDome !== false;
      domeMesh.scale.setScalar(reachR);
      floorReachRing.scale.setScalar(reachR);

      // 3. Drop Pallet Zone
      if (p.dropZone) {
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
        cGroup.position.copy(toThree(position[0], position[1], position[2]));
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

      // Dynamic 3D Workpieces (Chamfered Boxes, Turned Cylinders, Glossy Spheres)
      for (const wp of p.workpieces ?? []) {
        const isSel = wp.spec.id === p.selectedWorkpieceId;
        const s = wp.spec.sizeM;
        const geom =
          wp.spec.shape === "cylinder"
            ? new THREE.CylinderGeometry(s * 0.44, s * 0.44, s, 28)
            : wp.spec.shape === "sphere"
              ? new THREE.SphereGeometry(s * 0.5, 28, 20)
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
          halo.position.copy(toThree(wp.worldPos[0], wp.worldPos[1], wp.worldPos[2] - s * 0.48));
          dynamicGroup.add(halo);
        }
      }

      // Translucent Industrial Safety Obstacles
      if (p.showObstacles !== false) {
        for (const obs of p.obstacles ?? []) {
          const r = obs.sizeM * 0.55;
          const pos = toThree(obs.x, obs.y, obs.z);
          const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), obsMat);
          sphere.position.copy(pos);
          sphere.castShadow = true;
          dynamicGroup.add(sphere);

          const cage = new THREE.Mesh(new THREE.SphereGeometry(r * 1.03, 14, 10), obsWireMat);
          cage.position.copy(pos);
          dynamicGroup.add(cage);

          const equator = new THREE.Mesh(
            new THREE.TorusGeometry(r * 1.05, 0.0018, 8, 28),
            obsWireMat,
          );
          equator.rotation.x = Math.PI / 2;
          equator.position.copy(pos);
          dynamicGroup.add(equator);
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
            const qMap: Record<string, number> = {};
            for (let k = 0; k < p.planned.jointNames.length; k += 1) {
              qMap[p.planned.jointNames[k]!] = pt.positions[k] ?? 0;
            }
            const fk = solveFk(p.chain, qMap);
            curvePts.push(toThree(fk.x, fk.y, fk.z));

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
          const fk = solveFk(p.chain, step.joints);
          const color =
            step.action === "grasp"
              ? "#f59e0b"
              : step.action === "release"
                ? "#10b981"
                : step.id === p.selectedStepId
                  ? "#2563eb"
                  : "#475569";
          const isSelStep = step.id === p.selectedStepId;
          const pos = toThree(fk.x, fk.y, fk.z);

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

    applyCamera(props.cameraPreset, props.maxReachM, props.orbitYawOffsetDeg ?? 0);
    syncScene();

    let rafId = 0;
    const renderLoop = () => {
      rafId = window.requestAnimationFrame(renderLoop);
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
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      disposeChildren(robotMountHost);
      disposeChildren(ghostMountHost);
      disposeChildren(dynamicGroup);
      disposeChildren(pathGroup);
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
  }, [isJsdom]);

  useEffect(() => {
    engineRef.current?.syncScene();
  }, [
    props.chain,
    props.maxReachM,
    props.activeJoints,
    props.ghostJoints,
    props.showGhost,
    props.gripperApertureM,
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
    props.dropZone,
    props.planned,
    props.steps,
    props.selectedStepId,
    props.trailPoints,
    props.targetPos,
    props.targetRpy,
    props.targetReachable,
    props.selectedWorkpieceId,
    props.collisionPoint,
    props.contacts,
    props.showContactForces,
    props.linkVisualMeshes,
    props.mountFrames,
    props.fetchMeshBuffer,
  ]);

  useEffect(() => {
    engineRef.current?.applyCamera(
      props.cameraPreset,
      props.maxReachM,
      props.orbitYawOffsetDeg ?? 0,
    );
  }, [props.cameraPreset, props.maxReachM, props.orbitYawOffsetDeg]);

  if (isJsdom) {
    const meshCount = Object.keys(props.linkVisualMeshes ?? {}).length;
    const mountCount = (props.mountFrames ?? []).length;
    return (
      <div
        role="img"
        aria-label={props.ariaLabel}
        className="flex h-full min-h-[360px] w-full flex-1 items-center justify-center bg-[#ecf1f7] font-mono text-xs text-slate-500"
      >
        HIYELX Robotics 3D Stage · {props.chain.joints.length}-DOF ·{" "}
        {(props.conveyors ?? []).length} conveyor(s) · {(props.workpieces ?? []).length} part(s)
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
      className="h-full min-h-[360px] w-full flex-1 cursor-grab active:cursor-grabbing"
    />
  );
}
