import type {
  JointPositions,
  KinematicChainSpec,
  KinematicGroupChain,
  MotionTaskStep,
  Pose2D,
  RobotArchetype,
  WorkspaceObstacle,
} from "./index.ts";
import {
  getDefaultJointPositions,
  pointToObstacleDistanceM,
  solveFk,
  solveIk,
} from "./index.ts";

export interface RoutineSceneWorkpiece {
  readonly id: string;
  readonly name: string;
  readonly shape: "cube" | "box" | "cylinder" | "sphere";
  readonly position: readonly [number, number, number];
  readonly sizeM: number;
  readonly sizeXyz?: readonly [number, number, number];
  readonly color: string;
  readonly colorName?: string;
}

export interface RoutineSceneZone {
  readonly id: string;
  readonly name: string;
  readonly kind: "place" | "pick" | "keep_out" | "waypoint" | "inspect";
  readonly shape: "rect" | "circle";
  readonly position: readonly [number, number, number];
  readonly sizeXyz: readonly [number, number, number];
  readonly color: string;
  readonly colorName: string;
}

export interface SmartRoutineContext {
  readonly chain: KinematicChainSpec;
  readonly robotGroups?: readonly KinematicGroupChain[];
  readonly activeGroupId?: string | null;
  readonly workpieces: readonly RoutineSceneWorkpiece[];
  readonly zones: readonly RoutineSceneZone[];
  readonly obstacles: readonly WorkspaceObstacle[];
  readonly dropZone: readonly [number, number, number];
  readonly preferredObjectId?: string | null;
  readonly preferredZoneId?: string | null;
}

export interface ArchetypeRoutineOption {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly archetype: RobotArchetype;
}

export interface GeneratedRoutineResult {
  readonly ok: boolean;
  readonly steps: readonly MotionTaskStep[];
  readonly summary: string;
  readonly warnings: readonly string[];
}

export function resolveChainArchetype(chain: KinematicChainSpec): RobotArchetype {
  if (chain.archetype) return chain.archetype;
  if (chain.mobileBase && chain.joints.length >= 4) return "mobile_manipulator";
  if (chain.mobileBase) return "amr_diff";
  const firstY = Math.abs(chain.joints[0]?.originXyz[1] ?? 0);
  if (firstY >= 0.08 || chain.baseLink === "torso_link") return "bimanual";
  if (!chain.gripper && chain.joints.length === 2) return "gimbal";
  return "arm";
}

export function getRecommendedRoutinesForArchetype(
  archetype: RobotArchetype,
): readonly ArchetypeRoutineOption[] {
  if (archetype === "mobile_manipulator") {
    return [
      {
        id: "pick_place",
        label: "Mobile Pick & Place",
        description: "Deck-mounted 6-DOF arm picks target workpiece and places it in the drop zone",
        archetype: "mobile_manipulator",
      },
      {
        id: "multi_sort",
        label: "Station Multi-Sort",
        description: "Multi-object mobile cell sorting across active workspace zones",
        archetype: "mobile_manipulator",
      },
    ];
  }
  if (archetype === "bimanual") {
    return [
      {
        id: "bimanual_dual_sort",
        label: "Dual-Arm Sort",
        description: "Coordinated Left + Right arm sorting into Green & Purple zones",
        archetype: "bimanual",
      },
      {
        id: "bimanual_handover",
        label: "Center Handover",
        description: "Left arm picks → Center Handover Zone → Right arm delivers",
        archetype: "bimanual",
      },
    ];
  }
  if (archetype === "amr_diff") {
    return [
      {
        id: "amr_waypoint_patrol",
        label: "2D A* Waypoint Patrol",
        description: "Collision-free 2D Hybrid A* loop across scene waypoint zones",
        archetype: "amr_diff",
      },
      {
        id: "amr_return_dock",
        label: "Navigate to Dock",
        description: "Obstacle-avoiding return path to Charging Dock / Origin",
        archetype: "amr_diff",
      },
    ];
  }
  if (archetype === "gimbal") {
    return [
      {
        id: "gimbal_visual_scan",
        label: "Visual Target Lock Scan",
        description: "Locks forward +X optical boresight onto every scene target & zone",
        archetype: "gimbal",
      },
      {
        id: "gimbal_horizon_sweep",
        label: "Horizon Sweep",
        description: "Stabilized pan-tilt perimeter sweep returning to boresight zero",
        archetype: "gimbal",
      },
    ];
  }
  return [
    {
      id: "arm_pick_place",
      label: "Smart Pick & Place",
      description: "Environment-adaptive pick, obstacle-safe lift, and zone placement",
      archetype: "arm",
    },
    {
      id: "arm_multi_sort",
      label: "Multi-Zone Sort",
      description: "Sorts available workpieces sequentially across scene Place Zones",
      archetype: "arm",
    },
  ];
}

function wrapAngleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

function highestObstacleTopBetween(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  obstacles: readonly WorkspaceObstacle[],
): number {
  let maxTopZ = 0;
  const angA = Math.atan2(a[1], a[0]);
  const angB = Math.atan2(b[1], b[0]);
  const sweepDelta = wrapAngleDiff(angA, angB);
  const rA = Math.hypot(a[0], a[1]);
  const rB = Math.hypot(b[0], b[1]);
  const rMax = Math.max(rA, rB) + 0.16;

  for (const obs of obstacles) {
    const [ox, oy, oz] = obs.position;
    const halfH = obs.sizeXyz ? obs.sizeXyz[2] * 0.5 : obs.radiusM;
    const obsR = obs.sizeXyz
      ? Math.hypot(obs.sizeXyz[0] * 0.5, obs.sizeXyz[1] * 0.5)
      : obs.radiusM;
    // 1. Check 2D distance from obstacle center to Cartesian segment AB
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq > 1e-6
        ? Math.max(0, Math.min(1, ((ox - a[0]) * dx + (oy - a[1]) * dy) / lenSq))
        : 0;
    const px = a[0] + t * dx;
    const py = a[1] + t * dy;
    const dist2d = Math.hypot(ox - px, oy - py);

    // 2. Also check cylindrical joint-space sweep sector between angA and angB
    const rObs = Math.hypot(ox, oy);
    const angObs = Math.atan2(oy, ox);
    const relObs = wrapAngleDiff(angA, angObs);
    const inSector =
      rObs <= rMax + obsR &&
      (sweepDelta >= 0
        ? relObs >= -0.35 && relObs <= sweepDelta + 0.35
        : relObs <= 0.35 && relObs >= sweepDelta - 0.35);

    if (dist2d <= obsR + 0.16 || inSector) {
      maxTopZ = Math.max(maxTopZ, oz + halfH);
    }
  }
  return maxTopZ;
}

export function solveSafeCartesianPose(
  chain: KinematicChainSpec,
  pos: readonly [number, number, number],
  seed: JointPositions,
): { readonly joints: JointPositions; readonly reachable: boolean; readonly errM: number } {
  // Position IK with collision avoidance, seeded from previous pose for continuous branches
  const res = solveIk(
    chain,
    { x: pos[0], y: pos[1], z: pos[2] },
    seed,
    { avoidCollision: true, maxIterations: 90, toleranceM: 0.008 },
  );
  if (res.converged) {
    return { joints: res.joints, reachable: true, errM: res.positionErrorM };
  }
  const fallback = solveIk(
    chain,
    { x: pos[0], y: pos[1], z: pos[2] },
    getDefaultJointPositions(chain),
    { avoidCollision: false, maxIterations: 110, toleranceM: 0.014 },
  );
  return {
    joints: fallback.joints,
    reachable: fallback.positionErrorM <= 0.035,
    errM: fallback.positionErrorM,
  };
}

/**
 * Generates an environment-adaptive pick-and-place sequence for an articulated arm
 * (HIYELX Discobolus A6, HIYELX Kouros S5, or custom arm).
 */
export function buildSinglePickAndPlaceSteps(options: {
  readonly chain: KinematicChainSpec;
  readonly startJoints: JointPositions;
  readonly workpiece: RoutineSceneWorkpiece;
  readonly targetPos: readonly [number, number, number];
  readonly targetZoneId?: string | null;
  readonly targetZoneName?: string;
  readonly obstacles: readonly WorkspaceObstacle[];
  readonly idPrefix: string;
  readonly includeHomeStart?: boolean;
  readonly includeHomeEnd?: boolean;
  readonly companionJoints?: Readonly<Record<string, JointPositions>>;
}): {
  readonly steps: readonly MotionTaskStep[];
  readonly endJoints: JointPositions;
  readonly warnings: readonly string[];
} {
  const {
    chain,
    startJoints,
    workpiece,
    targetPos,
    targetZoneId = null,
    targetZoneName = "Place Zone",
    obstacles,
    idPrefix,
    includeHomeStart = true,
    includeHomeEnd = true,
    companionJoints,
  } = options;

  const warnings: string[] = [];
  const openAp = chain.gripper?.maxApertureM ?? 0.075;
  const graspAp = Math.max(0.012, Math.min(openAp * 0.72, workpiece.sizeM * 0.65));
  const halfH = (workpiece.sizeXyz?.[2] ?? workpiece.sizeM) * 0.5;

  const pickPos: readonly [number, number, number] = [
    workpiece.position[0],
    workpiece.position[1],
    Math.max(0.03, workpiece.position[2] + halfH * 0.45),
  ];
  const dropPos: readonly [number, number, number] = [
    targetPos[0],
    targetPos[1],
    Math.max(0.03, targetPos[2] + halfH * 1.15),
  ];

  const obsClearTop = highestObstacleTopBetween(pickPos, dropPos, obstacles);
  const transitZ = Math.min(
    0.58,
    Math.max(
      pickPos[2] + 0.13,
      dropPos[2] + 0.13,
      obsClearTop > 0 ? obsClearTop + halfH * 2 + 0.14 : 0.28,
    ),
  );

  // Cylindrical polar-arc midpoint keeps the arm cleanly away from the base singularity
  // and arcs smoothly above any divider obstacles along the swept shoulder path.
  const angPick = Math.atan2(pickPos[1], pickPos[0]);
  const angDrop = Math.atan2(dropPos[1], dropPos[0]);
  const midAngle = angPick + wrapAngleDiff(angPick, angDrop) * 0.5;
  const rMid = Math.max(
    0.22,
    Math.min(0.42, (Math.hypot(pickPos[0], pickPos[1]) + Math.hypot(dropPos[0], dropPos[1])) * 0.5),
  );

  const prePickPos: readonly [number, number, number] = [pickPos[0], pickPos[1], Math.min(0.56, pickPos[2] + 0.1)];
  const liftPos: readonly [number, number, number] = [pickPos[0], pickPos[1], transitZ];
  const midTransitPos: readonly [number, number, number] = [
    rMid * Math.cos(midAngle),
    rMid * Math.sin(midAngle),
    transitZ,
  ];
  const preDropPos: readonly [number, number, number] = [
    dropPos[0],
    dropPos[1],
    Math.min(0.58, Math.max(dropPos[2] + 0.12, obsClearTop > 0 ? obsClearTop + halfH * 2 + 0.12 : transitZ * 0.92)),
  ];

  const qPrePick = solveSafeCartesianPose(chain, prePickPos, startJoints);
  const qPick = solveSafeCartesianPose(chain, pickPos, qPrePick.joints);
  if (!qPick.reachable) {
    warnings.push(
      `"${workpiece.name}" at (${pickPos[0].toFixed(2)}, ${pickPos[1].toFixed(2)}, ${pickPos[2].toFixed(2)}) is near/beyond reach (Δ=${(qPick.errM * 1000).toFixed(0)} mm).`,
    );
  }
  const qLift = solveSafeCartesianPose(chain, liftPos, qPick.joints);
  const qMid = solveSafeCartesianPose(chain, midTransitPos, qLift.joints);
  const qPreDrop = solveSafeCartesianPose(chain, preDropPos, qMid.joints);
  const qDrop = solveSafeCartesianPose(chain, dropPos, qPreDrop.joints);
  if (!qDrop.reachable) {
    warnings.push(
      `"${targetZoneName}" at (${dropPos[0].toFixed(2)}, ${dropPos[1].toFixed(2)}, ${dropPos[2].toFixed(2)}) is near/beyond reach (Δ=${(qDrop.errM * 1000).toFixed(0)} mm).`,
    );
  }
  const qRetreat = solveSafeCartesianPose(chain, preDropPos, qDrop.joints);

  const compPatch = companionJoints ? { companionJoints: { ...companionJoints } } : {};
  const steps: MotionTaskStep[] = [];

  if (includeHomeStart) {
    steps.push({
      id: `${idPrefix}-home`,
      name: "Home",
      joints: { ...startJoints },
      action: "move",
      gripperApertureM: openAp,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space: "joint",
      targetObjectId: null,
      ...compPatch,
    });
  }

  steps.push(
    {
      id: `${idPrefix}-approach`,
      name: `Approach ${workpiece.name}`,
      joints: qPrePick.joints,
      action: "approach",
      gripperApertureM: openAp,
      dwellS: 0,
      blendRadiusM: 0.02,
      speedScale: 0.85,
      space: "joint",
      targetObjectId: null,
      ...compPatch,
    },
    {
      id: `${idPrefix}-grasp`,
      name: `Grasp ${workpiece.name}`,
      joints: qPick.joints,
      action: "grasp",
      gripperApertureM: graspAp,
      dwellS: 0.22,
      blendRadiusM: 0,
      speedScale: 0.55,
      space: "cartesian",
      targetObjectId: workpiece.id,
      ...compPatch,
    },
    {
      id: `${idPrefix}-lift`,
      name: `Lift ${workpiece.name}`,
      joints: qLift.joints,
      action: "retract",
      gripperApertureM: graspAp,
      dwellS: 0,
      blendRadiusM: 0.025,
      speedScale: 0.78,
      space: "cartesian",
      targetObjectId: workpiece.id,
      ...compPatch,
    },
  );

  if (obsClearTop > 0.04) {
    steps.push({
      id: `${idPrefix}-clear-transit`,
      name: `Clear Obstacle → ${targetZoneName}`,
      joints: qMid.joints,
      action: "move",
      gripperApertureM: graspAp,
      dwellS: 0,
      blendRadiusM: 0.03,
      speedScale: 0.8,
      space: "joint",
      targetObjectId: workpiece.id,
      ...compPatch,
    });
  }

  steps.push(
    {
      id: `${idPrefix}-pre-place`,
      name: `Above ${targetZoneName}`,
      joints: qPreDrop.joints,
      action: "approach",
      gripperApertureM: graspAp,
      dwellS: 0,
      blendRadiusM: 0.02,
      speedScale: 0.82,
      space: "joint",
      targetObjectId: workpiece.id,
      ...compPatch,
    },
    {
      id: `${idPrefix}-release`,
      name: `Place in ${targetZoneName}`,
      joints: qDrop.joints,
      action: "release",
      gripperApertureM: openAp,
      dwellS: 0.22,
      blendRadiusM: 0,
      speedScale: 0.52,
      space: "cartesian",
      targetObjectId: workpiece.id,
      targetZoneId,
      targetReleasePosition: [targetPos[0], targetPos[1], targetPos[2] + halfH],
      ...compPatch,
    },
    {
      id: `${idPrefix}-retreat`,
      name: `Retreat from ${targetZoneName}`,
      joints: qRetreat.joints,
      action: "retract",
      gripperApertureM: openAp,
      dwellS: 0,
      blendRadiusM: 0.02,
      speedScale: 0.85,
      space: "cartesian",
      targetObjectId: null,
      ...compPatch,
    },
  );

  let endJoints = qRetreat.joints;
  if (includeHomeEnd) {
    const home = getDefaultJointPositions(chain);
    steps.push({
      id: `${idPrefix}-return-home`,
      name: "Return Home",
      joints: home,
      action: "move",
      gripperApertureM: openAp,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space: "joint",
      targetObjectId: null,
      ...compPatch,
    });
    endJoints = home;
  }

  return { steps, endJoints, warnings };
}

/**
 * Deterministic 2D A* planner on an occupancy grid for differential-drive AMRs (HIYELX Nike R2).
 */
export function planAmrPath2D(
  start: Pose2D,
  goal: readonly [number, number],
  obstacles: readonly WorkspaceObstacle[],
  footprintRadiusM = 0.21,
): readonly Pose2D[] {
  const res = 0.08;
  const minX = -1.6;
  const maxX = 1.6;
  const minY = -1.6;
  const maxY = 1.6;
  const cols = Math.round((maxX - minX) / res) + 1;
  const rows = Math.round((maxY - minY) / res) + 1;

  const toGrid = (x: number, y: number): [number, number] => [
    Math.max(0, Math.min(cols - 1, Math.round((x - minX) / res))),
    Math.max(0, Math.min(rows - 1, Math.round((y - minY) / res))),
  ];
  const toWorld = (gx: number, gy: number): [number, number] => [minX + gx * res, minY + gy * res];
  const key = (gx: number, gy: number) => gy * cols + gx;

  const isFree = (gx: number, gy: number): boolean => {
    const [wx, wy] = toWorld(gx, gy);
    for (const obs of obstacles) {
      const dist = pointToObstacleDistanceM([wx, wy, 0.12], obs);
      if (dist < footprintRadiusM) return false;
    }
    return true;
  };

  const [sx, sy] = toGrid(start.x, start.y);
  const [ex, ey] = toGrid(goal[0], goal[1]);

  if (sx === ex && sy === ey) {
    return [{ x: goal[0], y: goal[1], theta: start.theta }];
  }

  const gScore = new Map<number, number>();
  const fScore = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const openSet = new Set<number>();
  const closed = new Set<number>();

  const startKey = key(sx, sy);
  const goalKey = key(ex, ey);
  gScore.set(startKey, 0);
  fScore.set(startKey, Math.hypot(ex - sx, ey - sy));
  openSet.add(startKey);

  const dirs: readonly [number, number, number][] = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.4142],
    [1, -1, 1.4142],
    [-1, 1, 1.4142],
    [-1, -1, 1.4142],
  ];

  let found = false;
  let iterations = 0;
  while (openSet.size > 0 && iterations < 5000) {
    iterations += 1;
    let current = -1;
    let bestF = Infinity;
    for (const k of openSet) {
      const f = fScore.get(k) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = k;
      }
    }
    if (current < 0) break;
    if (current === goalKey) {
      found = true;
      break;
    }
    openSet.delete(current);
    closed.add(current);

    const cx = current % cols;
    const cy = Math.floor(current / cols);
    const curG = gScore.get(current) ?? Infinity;

    for (const [dx, dy, cost] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      if (nk !== goalKey && !isFree(nx, ny)) continue;
      const tentative = curG + cost;
      if (tentative < (gScore.get(nk) ?? Infinity)) {
        cameFrom.set(nk, current);
        gScore.set(nk, tentative);
        fScore.set(nk, tentative + Math.hypot(ex - nx, ey - ny));
        openSet.add(nk);
      }
    }
  }

  const rawPoints: [number, number][] = [];
  if (found) {
    let cur: number | undefined = goalKey;
    while (cur !== undefined) {
      const cx = cur % cols;
      const cy = Math.floor(cur / cols);
      rawPoints.unshift(toWorld(cx, cy));
      cur = cameFrom.get(cur);
    }
    rawPoints[rawPoints.length - 1] = [goal[0], goal[1]];
  } else {
    rawPoints.push([start.x, start.y], [goal[0], goal[1]]);
  }

  // Subsample / simplify collinear grid nodes so waypoints are crisp and smooth
  const simplified: [number, number][] = [rawPoints[0]!];
  for (let i = 1; i < rawPoints.length - 1; i += 1) {
    const prev = simplified[simplified.length - 1]!;
    const cur = rawPoints[i]!;
    const next = rawPoints[i + 1]!;
    const v1x = cur[0] - prev[0];
    const v1y = cur[1] - prev[1];
    const v2x = next[0] - cur[0];
    const v2y = next[1] - cur[1];
    const cross = Math.abs(v1x * v2y - v1y * v2x);
    const dist = Math.hypot(v1x, v1y);
    if (cross > 1e-3 || dist >= 0.35) {
      simplified.push(cur);
    }
  }
  if (rawPoints.length > 1) {
    simplified.push(rawPoints[rawPoints.length - 1]!);
  }

  const poses: Pose2D[] = [];
  let prevTheta = start.theta;
  for (let i = 0; i < simplified.length; i += 1) {
    const cur = simplified[i]!;
    let theta = prevTheta;
    if (i < simplified.length - 1) {
      const next = simplified[i + 1]!;
      if (Math.hypot(next[0] - cur[0], next[1] - cur[1]) > 1e-4) {
        theta = Math.atan2(next[1] - cur[1], next[0] - cur[0]);
      }
    } else if (i > 0) {
      const prev = simplified[i - 1]!;
      if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) > 1e-4) {
        theta = Math.atan2(cur[1] - prev[1], cur[0] - prev[0]);
      }
    }
    poses.push({ x: Number(cur[0].toFixed(3)), y: Number(cur[1].toFixed(3)), theta });
    prevTheta = theta;
  }
  return poses;
}

/**
 * Converts 2D AMR Pose2D waypoints into MotionTaskSteps with physically consistent
 * differential-drive wheel angles (`left_wheel_joint`, `right_wheel_joint`).
 */
export function buildAmrNavigationSteps(
  chain: KinematicChainSpec,
  targets: readonly { readonly name: string; readonly xy: readonly [number, number]; readonly zoneId?: string | null }[],
  obstacles: readonly WorkspaceObstacle[],
  startPose: Pose2D = { x: 0, y: 0, theta: 0 },
): readonly MotionTaskStep[] {
  const wheelR = chain.mobileBase?.wheelRadiusM ?? 0.055;
  const trackW = chain.mobileBase?.trackWidthM ?? 0.29;
  const leftName = chain.joints[0]?.name ?? "left_wheel_joint";
  const rightName = chain.joints[1]?.name ?? "right_wheel_joint";

  let curPose = startPose;
  let leftRad = 0;
  let rightRad = 0;
  const steps: MotionTaskStep[] = [
    {
      id: "amr-start",
      name: "Origin",
      joints: { [leftName]: 0, [rightName]: 0 },
      basePose2D: curPose,
      action: "move",
      gripperApertureM: 0,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space: "joint",
      targetObjectId: null,
    },
  ];

  let stepIdx = 1;
  for (const tgt of targets) {
    const path = planAmrPath2D(curPose, tgt.xy, obstacles);
    for (let i = 1; i < path.length; i += 1) {
      const nextPose = path[i]!;
      const ds = Math.hypot(nextPose.x - curPose.x, nextPose.y - curPose.y);
      let dTheta = nextPose.theta - curPose.theta;
      while (dTheta > Math.PI) dTheta -= Math.PI * 2;
      while (dTheta < -Math.PI) dTheta += Math.PI * 2;
      leftRad += (ds - dTheta * trackW * 0.5) / wheelR;
      rightRad += (ds + dTheta * trackW * 0.5) / wheelR;
      const isFinal = i === path.length - 1;
      steps.push({
        id: `amr-wp-${stepIdx++}`,
        name: isFinal ? `Arrive: ${tgt.name}` : `Nav via ${tgt.name}`,
        joints: {
          [leftName]: Number(leftRad.toFixed(3)),
          [rightName]: Number(rightRad.toFixed(3)),
        },
        basePose2D: nextPose,
        action: isFinal ? "dwell" : "move",
        gripperApertureM: 0,
        dwellS: isFinal ? 0.35 : 0,
        blendRadiusM: isFinal ? 0 : 0.04,
        speedScale: isFinal ? 0.72 : 0.88,
        space: "joint",
        targetObjectId: null,
        targetZoneId: isFinal ? (tgt.zoneId ?? null) : null,
      });
      curPose = nextPose;
    }
  }
  return steps;
}

/**
 * Computes exact pan_yaw & tilt_pitch joint angles for HIYELX Apollo G2 forward +X optical gimbal
 * to lock onto a 3D world point [x, y, z].
 */
export function solveGimbalAimAngles(
  chain: KinematicChainSpec,
  worldPoint: readonly [number, number, number],
): JointPositions {
  const headZ =
    (chain.joints[0]?.originXyz[2] ?? 0.058) + (chain.joints[1]?.originXyz[2] ?? 0.085);
  const dx = worldPoint[0];
  const dy = worldPoint[1];
  const dz = worldPoint[2] - headZ;
  const horiz = Math.max(1e-4, Math.hypot(dx, dy));

  const rawPan = Math.atan2(dy, dx);
  // Rotating +Y axis by negative pitch lifts the +X boresight upward toward +Z!
  const rawTilt = -Math.atan2(dz, horiz);

  const panJoint = chain.joints[0];
  const tiltJoint = chain.joints[1];
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

  return {
    ...(panJoint
      ? { [panJoint.name]: Number(clamp(rawPan, panJoint.limit.lowerRad, panJoint.limit.upperRad).toFixed(4)) }
      : {}),
    ...(tiltJoint
      ? { [tiltJoint.name]: Number(clamp(rawTilt, tiltJoint.limit.lowerRad, tiltJoint.limit.upperRad).toFixed(4)) }
      : {}),
  };
}

export function generateSmartRoutine(
  routineId: string,
  ctx: SmartRoutineContext,
): GeneratedRoutineResult {
  const archetype = resolveChainArchetype(ctx.chain);
  const home = getDefaultJointPositions(ctx.chain);

  // 1. Mobile AMR (HIYELX Nike R2)
  if (archetype === "amr_diff") {
    const waypoints = ctx.zones.filter((z) => z.kind === "waypoint" || z.kind === "place");
    const targets =
      routineId === "amr_return_dock"
        ? [{ name: "Charging Dock / Origin", xy: [0, 0] as const, zoneId: null }]
        : waypoints.length > 0
          ? [
              ...waypoints.map((z) => ({
                name: z.name,
                xy: [z.position[0], z.position[1]] as const,
                zoneId: z.id,
              })),
              { name: "Home Origin", xy: [0, 0] as const, zoneId: null },
            ]
          : [
              { name: "North-East Point", xy: [0.85, 0.45] as const, zoneId: null },
              { name: "South-East Point", xy: [0.8, -0.45] as const, zoneId: null },
              { name: "Home Origin", xy: [0, 0] as const, zoneId: null },
            ];
    const steps = buildAmrNavigationSteps(ctx.chain, targets, ctx.obstacles);
    return {
      ok: true,
      steps,
      summary: `Planned 2D A* navigation across ${targets.length} waypoints (${steps.length} steps).`,
      warnings: [],
    };
  }

  // 2. Optical Gimbal (HIYELX Apollo G2)
  if (archetype === "gimbal") {
    const steps: MotionTaskStep[] = [
      {
        id: "gimbal-zero",
        name: "Boresight Zero",
        joints: home,
        action: "move",
        gripperApertureM: 0,
        dwellS: 0,
        blendRadiusM: 0,
        speedScale: 0.85,
        space: "joint",
        targetObjectId: null,
      },
    ];
    if (routineId === "gimbal_horizon_sweep") {
      const sweepPts: readonly { readonly name: string; readonly xyz: readonly [number, number, number] }[] = [
        { name: "Sweep Left (-55°)", xyz: [0.35, 0.48, 0.24] },
        { name: "Sweep Center High", xyz: [0.5, 0.0, 0.36] },
        { name: "Sweep Right (+55°)", xyz: [0.35, -0.48, 0.2] },
      ];
      sweepPts.forEach((pt, idx) => {
        steps.push({
          id: `gimbal-sweep-${idx + 1}`,
          name: pt.name,
          joints: solveGimbalAimAngles(ctx.chain, pt.xyz),
          action: "dwell",
          gripperApertureM: 0,
          dwellS: 0.35,
          blendRadiusM: 0.01,
          speedScale: 0.78,
          space: "joint",
          targetObjectId: null,
        });
      });
    } else {
      const targets: { readonly name: string; readonly xyz: readonly [number, number, number] }[] = [
        ...ctx.workpieces.map((w) => ({ name: `Track ${w.name}`, xyz: w.position })),
        ...ctx.zones
          .filter((z) => z.kind === "inspect")
          .map((z) => ({ name: `Inspect ${z.name}`, xyz: [z.position[0], z.position[1], Math.max(0.18, z.position[2])] as const })),
      ];
      if (targets.length === 0) {
        targets.push(
          { name: "Target Left", xyz: [0.46, 0.24, 0.28] },
          { name: "Target Right", xyz: [0.46, -0.24, 0.2] },
        );
      }
      targets.forEach((t, idx) => {
        steps.push({
          id: `gimbal-track-${idx + 1}`,
          name: t.name,
          joints: solveGimbalAimAngles(ctx.chain, t.xyz),
          action: "dwell",
          gripperApertureM: 0,
          dwellS: 0.45,
          blendRadiusM: 0,
          speedScale: 0.75,
          space: "joint",
          targetObjectId: null,
        });
      });
    }
    steps.push({
      id: "gimbal-return",
      name: "Return Zero",
      joints: home,
      action: "move",
      gripperApertureM: 0,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space: "joint",
      targetObjectId: null,
    });
    return {
      ok: true,
      steps,
      summary: `Generated ${steps.length}-step forward +X optical tracking scan.`,
      warnings: [],
    };
  }

  // 3. Bimanual Dual-Arm (HIYELX Laocoon B8)
  if (archetype === "bimanual") {
    const groups = ctx.robotGroups ?? [];
    const companionGrp = groups.find((g) => g.chain.id !== ctx.chain.id) ?? null;
    const compHome = companionGrp ? getDefaultJointPositions(companionGrp.chain) : undefined;
    const isLeftActive = ctx.chain.id.includes("left") || (ctx.activeGroupId?.includes("left") ?? true);
    const activeWp =
      ctx.workpieces.find((w) => (isLeftActive ? w.position[1] >= 0 : w.position[1] <= 0)) ??
      ctx.workpieces[0];
    const placeZones = ctx.zones.filter((z) => z.kind === "place");
    const handoverZone = ctx.zones.find((z) => z.kind === "inspect" || z.name.toLowerCase().includes("handover"));
    const targetZone =
      routineId === "bimanual_handover" && handoverZone
        ? handoverZone
        : placeZones.find((z) => (isLeftActive ? z.position[1] >= 0 : z.position[1] <= 0)) ??
          placeZones[0];

    if (!activeWp) {
      return {
        ok: false,
        steps: [
          {
            id: "step-1",
            name: "Home",
            joints: home,
            action: "move",
            gripperApertureM: ctx.chain.gripper?.maxApertureM ?? 0.068,
            dwellS: 0,
            blendRadiusM: 0,
            speedScale: 0.85,
            space: "joint",
            targetObjectId: null,
          },
        ],
        summary: "Add at least one workpiece in the Scene tab to run bimanual routines.",
        warnings: ["No workpiece available in the Working Environment."],
      };
    }

    // Companion arm also mirrors into a cooperative support / secondary pick pose!
    let companionWorkMap: Readonly<Record<string, JointPositions>> | undefined =
      companionGrp && compHome ? { [companionGrp.groupId]: compHome } : undefined;
    if (companionGrp && compHome) {
      const compTarget: readonly [number, number, number] =
        routineId === "bimanual_handover" && handoverZone
          ? [handoverZone.position[0], handoverZone.position[1] + (isLeftActive ? -0.09 : 0.09), handoverZone.position[2]]
          : [0.26, isLeftActive ? -0.22 : 0.22, 0.3];
      companionWorkMap = {
        [companionGrp.groupId]: solveSafeCartesianPose(companionGrp.chain, compTarget, compHome).joints,
      };
    }

    const built = buildSinglePickAndPlaceSteps({
      chain: ctx.chain,
      startJoints: home,
      workpiece: activeWp,
      targetPos: targetZone?.position ?? ctx.dropZone,
      targetZoneId: targetZone?.id ?? null,
      targetZoneName: targetZone?.name ?? "Target Zone",
      obstacles: ctx.obstacles,
      idPrefix: routineId,
      ...(companionWorkMap ? { companionJoints: companionWorkMap } : {}),
    });
    // Start & end companion cleanly at home
    const compHomeMap: Readonly<Record<string, JointPositions>> | undefined =
      companionGrp && compHome ? { [companionGrp.groupId]: { ...compHome } } : undefined;
    const syncedSteps: readonly MotionTaskStep[] = built.steps.map((s, idx) =>
      compHomeMap && (idx === 0 || idx === built.steps.length - 1)
        ? { ...s, companionJoints: compHomeMap }
        : s,
    );
    return {
      ok: true,
      steps: syncedSteps,
      summary:
        routineId === "bimanual_handover"
          ? `Planned synchronized bimanual handover of ${activeWp.name} to ${targetZone?.name ?? "Handover Zone"}.`
          : `Planned coordinated dual-arm sort for ${activeWp.name} → ${targetZone?.name ?? "Place Zone"}.`,
      warnings: built.warnings,
    };
  }

  // 4. Single Manipulator Arm (HIYELX Discobolus A6, HIYELX Kouros S5, Custom Arm)
  const placeZones = ctx.zones.filter((z) => z.kind === "place");
  if (routineId === "arm_multi_sort" && ctx.workpieces.length >= 2 && placeZones.length >= 2) {
    let cursor = home;
    const allSteps: MotionTaskStep[] = [];
    const warnings: string[] = [];
    const count = Math.min(ctx.workpieces.length, placeZones.length, 3);
    for (let i = 0; i < count; i += 1) {
      const wp = ctx.workpieces[i]!;
      const zn = placeZones[i % placeZones.length]!;
      const part = buildSinglePickAndPlaceSteps({
        chain: ctx.chain,
        startJoints: cursor,
        workpiece: wp,
        targetPos: zn.position,
        targetZoneId: zn.id,
        targetZoneName: zn.name,
        obstacles: ctx.obstacles,
        idPrefix: `sort-${i + 1}`,
        includeHomeStart: i === 0,
        includeHomeEnd: i === count - 1,
      });
      allSteps.push(...part.steps);
      cursor = part.endJoints;
      warnings.push(...part.warnings);
    }
    return {
      ok: true,
      steps: allSteps,
      summary: `Planned multi-zone sort of ${count} objects (${allSteps.length} steps).`,
      warnings,
    };
  }

  const chosenWp =
    ctx.workpieces.find((w) => w.id === ctx.preferredObjectId) ?? ctx.workpieces[0];
  const chosenZone =
    ctx.zones.find((z) => z.id === ctx.preferredZoneId) ??
    placeZones[0] ??
    null;

  if (!chosenWp) {
    const fk = solveFk(ctx.chain, home);
    return {
      ok: false,
      steps: [
        {
          id: "step-1",
          name: "Home",
          joints: home,
          action: "move",
          gripperApertureM: ctx.chain.gripper?.maxApertureM ?? 0.07,
          dwellS: 0,
          blendRadiusM: 0,
          speedScale: 0.85,
          space: "joint",
          targetObjectId: null,
        },
      ],
      summary: `No workpiece in scene (TCP at ${fk.x.toFixed(2)}, ${fk.y.toFixed(2)}, ${fk.z.toFixed(2)} m).`,
      warnings: ["Add a workpiece in the Scene tab to run Smart Pick & Place."],
    };
  }

  const built = buildSinglePickAndPlaceSteps({
    chain: ctx.chain,
    startJoints: home,
    workpiece: chosenWp,
    targetPos: chosenZone?.position ?? ctx.dropZone,
    targetZoneId: chosenZone?.id ?? null,
    targetZoneName: chosenZone?.name ?? "Place Zone",
    obstacles: ctx.obstacles,
    idPrefix: "pick-place",
  });
  return {
    ok: true,
    steps: built.steps,
    summary: `Planned Smart Pick & Place: ${chosenWp.name} → ${chosenZone?.name ?? "Drop Zone"} (${built.steps.length} steps).`,
    warnings: built.warnings,
  };
}
