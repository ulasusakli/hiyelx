export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly roll: number;
  readonly pitch: number;
  readonly yaw: number;
}

export interface JointLimit {
  readonly lowerRad: number;
  readonly upperRad: number;
  readonly maxVelocityRadS: number;
  readonly maxAccelerationRadS2: number;
  readonly maxEffortNm: number;
  readonly maxJerkRadS3: number;
}

export interface JointSpec {
  readonly name: string;
  readonly parentLink: string;
  readonly childLink: string;
  readonly originXyz: readonly [number, number, number];
  readonly originRpy: readonly [number, number, number];
  readonly axisXyz: readonly [number, number, number];
  readonly limit: JointLimit;
}

export interface KinematicChainSpec {
  readonly id: string;
  readonly label: string;
  readonly baseLink: string;
  readonly joints: readonly JointSpec[];
}

export type JointPositions = Readonly<Record<string, number>>;
export type MotionProfile = "smooth" | "trapezoidal" | "s_curve";
export type PlanningSpace = "joint" | "cartesian";
export type GateStatus = "pass" | "warn" | "fail";

export interface ClearanceReport {
  readonly minClearanceM: number;
  readonly minClearanceMm: number;
  readonly closestPair: readonly [string, string] | null;
  readonly colliding: boolean;
}

export interface PoseDiagnostics {
  readonly pose: Pose;
  readonly manipulability: number;
  readonly conditionNumber: number;
  readonly nearSingularity: boolean;
  readonly clearance: ClearanceReport;
  readonly minLimitMarginRad: number;
}

export interface IkSolveResult {
  readonly converged: boolean;
  readonly reachable: boolean;
  readonly selfCollision: boolean;
  readonly joints: JointPositions;
  readonly achievedPose: Pose;
  readonly positionErrorM: number;
  readonly iterations: number;
  readonly solveTimeMs: number;
  readonly manipulability: number;
  readonly conditionNumber: number;
  readonly minClearanceMm: number;
  readonly reason: string | null;
}

export interface TrajectoryPoint {
  readonly timeS: number;
  readonly positions: readonly number[];
  readonly velocities: readonly number[];
  readonly accelerations: readonly number[];
  readonly jerks: readonly number[];
  readonly torquesNm: readonly number[];
  readonly manipulability: number;
  readonly conditionNumber: number;
  readonly minClearanceMm: number;
}

export interface PlannedTrajectory {
  readonly jointNames: readonly string[];
  readonly dtS: number;
  readonly sampleRateHz: number;
  readonly profile: MotionProfile;
  readonly space: PlanningSpace;
  readonly durationS: number;
  readonly maxVelocityRadS: number;
  readonly maxAccelerationRadS2: number;
  readonly maxJerkRadS3: number;
  readonly maxTorqueNm: number;
  readonly points: readonly TrajectoryPoint[];
}

export interface PreFlightGate {
  readonly name: string;
  readonly status: GateStatus;
  readonly metric: string;
  readonly threshold: string;
  readonly detail: string;
}

export interface JointUsageSummary {
  readonly jointName: string;
  readonly maxVelocityRatio: number;
  readonly maxAccelerationRatio: number;
  readonly maxJerkRatio: number;
  readonly maxTorqueRatio: number;
  readonly minLimitMarginRad: number;
}

export interface MotionAnalysisReport {
  readonly passed: boolean;
  readonly status: GateStatus;
  readonly durationS: number;
  readonly frameCount: number;
  readonly sampleRateHz: number;
  readonly minManipulability: number;
  readonly maxConditionNumber: number;
  readonly worstSingularityTimeS: number;
  readonly minClearanceMm: number;
  readonly closestLinkPair: readonly [string, string] | null;
  readonly peakVelocityRatio: number;
  readonly peakAccelerationRatio: number;
  readonly peakJerkRatio: number;
  readonly peakTorqueRatio: number;
  readonly jointSummaries: readonly JointUsageSummary[];
  readonly gates: readonly PreFlightGate[];
}

export type TrajectoryPlanOutcome =
  | { readonly ok: true; readonly trajectory: PlannedTrajectory; readonly report: MotionAnalysisReport }
  | { readonly ok: false; readonly reason: string; readonly code: "limit" | "collision" | "input" };

export const PRESET_KINEMATIC_CHAINS: Readonly<Record<string, KinematicChainSpec>> = {
  "4-dof-arm": {
    id: "4-dof-arm",
    label: "4-DOF Manipulator Arm (MG995)",
    baseLink: "base_link",
    joints: [
      {
        name: "base_yaw",
        parentLink: "base_link",
        childLink: "link_1",
        originXyz: [0, 0, 0.08],
        originRpy: [0, 0, 0],
        axisXyz: [0, 0, 1],
        limit: { lowerRad: 0.0, upperRad: 3.1416, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
      },
      {
        name: "shoulder_pitch",
        parentLink: "link_1",
        childLink: "link_2",
        originXyz: [0, 0, 0.12],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        limit: { lowerRad: 0.2618, upperRad: 2.8798, maxVelocityRadS: 2.618, maxAccelerationRadS2: 5.236, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
      },
      {
        name: "elbow_pitch",
        parentLink: "link_2",
        childLink: "link_3",
        originXyz: [0, 0, 0.18],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        limit: { lowerRad: 0.0, upperRad: 3.1416, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
      },
      {
        name: "wrist_pitch",
        parentLink: "link_3",
        childLink: "ee_link",
        originXyz: [0, 0, 0.14],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        limit: { lowerRad: 0.0, upperRad: 3.1416, maxVelocityRadS: 4.1888, maxAccelerationRadS2: 8.3776, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
      },
    ],
  },
  "6-dof-arm": {
    id: "6-dof-arm",
    label: "6-DOF Articulated Arm (XL430)",
    baseLink: "base_link",
    joints: [
      {
        name: "joint_1",
        parentLink: "base_link",
        childLink: "link_1",
        originXyz: [0, 0, 0.1],
        originRpy: [0, 0, 0],
        axisXyz: [0, 0, 1],
        limit: { lowerRad: -2.967, upperRad: 2.967, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.4, maxJerkRadS3: 25.0 },
      },
      {
        name: "joint_2",
        parentLink: "link_1",
        childLink: "link_2",
        originXyz: [0, 0, 0.14],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        limit: { lowerRad: -2.967, upperRad: 2.967, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.4, maxJerkRadS3: 25.0 },
      },
      {
        name: "joint_3",
        parentLink: "link_2",
        childLink: "link_3",
        originXyz: [0, 0, 0.24],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        limit: { lowerRad: -2.967, upperRad: 2.967, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.4, maxJerkRadS3: 25.0 },
      },
      {
        name: "joint_4",
        parentLink: "link_3",
        childLink: "link_4",
        originXyz: [0, 0, 0.18],
        originRpy: [0, 0, 0],
        axisXyz: [1, 0, 0],
        limit: { lowerRad: -2.967, upperRad: 2.967, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.4, maxJerkRadS3: 25.0 },
      },
      {
        name: "joint_5",
        parentLink: "link_4",
        childLink: "link_5",
        originXyz: [0, 0, 0.1],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        limit: { lowerRad: -2.967, upperRad: 2.967, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.4, maxJerkRadS3: 25.0 },
      },
      {
        name: "joint_6",
        parentLink: "link_5",
        childLink: "ee_link",
        originXyz: [0, 0, 0.08],
        originRpy: [0, 0, 0],
        axisXyz: [0, 0, 1],
        limit: { lowerRad: -2.967, upperRad: 2.967, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.4, maxJerkRadS3: 25.0 },
      },
    ],
  },
  gimbal: {
    id: "gimbal",
    label: "2-Axis Stabilized Gimbal (XL430)",
    baseLink: "base_link",
    joints: [
      {
        name: "pan_servo",
        parentLink: "base_link",
        childLink: "pan_link",
        originXyz: [0, 0, 0.06],
        originRpy: [0, 0, 0],
        axisXyz: [0, 0, 1],
        limit: { lowerRad: -2.094, upperRad: 2.094, maxVelocityRadS: 5.236, maxAccelerationRadS2: 10.472, maxEffortNm: 1.4, maxJerkRadS3: 30.0 },
      },
      {
        name: "tilt_servo",
        parentLink: "pan_link",
        childLink: "camera_link",
        originXyz: [0, 0, 0.05],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        limit: { lowerRad: -1.047, upperRad: 1.047, maxVelocityRadS: 5.236, maxAccelerationRadS2: 10.472, maxEffortNm: 1.4, maxJerkRadS3: 30.0 },
      },
    ],
  },
};

export function getPresetKinematicChain(templateId: string | null | undefined): KinematicChainSpec {
  if (templateId && Object.hasOwn(PRESET_KINEMATIC_CHAINS, templateId)) {
    return PRESET_KINEMATIC_CHAINS[templateId]!;
  }
  return PRESET_KINEMATIC_CHAINS["4-dof-arm"]!;
}

export function getDefaultJointPositions(chain: KinematicChainSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (const joint of chain.joints) {
    out[joint.name] = Number((0.5 * (joint.limit.lowerRad + joint.limit.upperRad)).toFixed(4));
  }
  return out;
}

export function getChainMaxReachM(chain: KinematicChainSpec): number {
  return chain.joints.reduce(
    (sum, j) => sum + Math.hypot(j.originXyz[0], j.originXyz[1], j.originXyz[2]),
    0,
  );
}

type Mat4 = [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
];

const IDENTITY: Mat4 = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [0, 0, 0, 1],
];

function mat4Mul(a: Mat4, b: Mat4): Mat4 {
  const out: Mat4 = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 1],
  ];
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      out[r]![c] =
        a[r]![0] * b[0][c]! +
        a[r]![1] * b[1][c]! +
        a[r]![2] * b[2][c]! +
        a[r]![3] * b[3][c]!;
    }
  }
  return out;
}

function transformXyzRpy(
  xyz: readonly [number, number, number],
  rpy: readonly [number, number, number],
): Mat4 {
  const cr = Math.cos(rpy[0]);
  const sr = Math.sin(rpy[0]);
  const cp = Math.cos(rpy[1]);
  const sp = Math.sin(rpy[1]);
  const cy = Math.cos(rpy[2]);
  const sy = Math.sin(rpy[2]);
  return [
    [cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr, xyz[0]],
    [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr, xyz[1]],
    [-sp, cp * sr, cp * cr, xyz[2]],
    [0, 0, 0, 1],
  ];
}

function rotAxisAngle(axis: readonly [number, number, number], angle: number): Mat4 {
  const norm = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const ux = axis[0] / norm;
  const uy = axis[1] / norm;
  const uz = axis[2] / norm;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const oc = 1 - c;
  return [
    [c + ux * ux * oc, ux * uy * oc - uz * s, ux * uz * oc + uy * s, 0],
    [uy * ux * oc + uz * s, c + uy * uy * oc, uy * uz * oc - ux * s, 0],
    [uz * ux * oc - uy * s, uz * uy * oc + ux * s, c + uz * uz * oc, 0],
    [0, 0, 0, 1],
  ];
}

function forwardTransforms(chain: KinematicChainSpec, q: readonly number[]): Mat4[] {
  const transforms: Mat4[] = [IDENTITY];
  let current = IDENTITY;
  for (let i = 0; i < chain.joints.length; i += 1) {
    const spec = chain.joints[i]!;
    const angle = q[i] ?? 0;
    const tOrigin = transformXyzRpy(spec.originXyz, spec.originRpy);
    const tRot = rotAxisAngle(spec.axisXyz, angle);
    current = mat4Mul(mat4Mul(current, tOrigin), tRot);
    transforms.push(current);
  }
  return transforms;
}

function mat4ToPose(mat: Mat4): Pose {
  const r20 = Math.max(-1, Math.min(1, -mat[2][0]));
  const pitch = Math.asin(r20);
  const roll = Math.abs(Math.cos(pitch)) > 1e-7 ? Math.atan2(mat[2][1], mat[2][2]) : 0;
  const yaw =
    Math.abs(Math.cos(pitch)) > 1e-7
      ? Math.atan2(mat[1][0], mat[0][0])
      : Math.atan2(-mat[0][1], mat[1][1]);
  return { x: mat[0][3], y: mat[1][3], z: mat[2][3], roll, pitch, yaw };
}

function symmetricEigenvalues3x3(mat: number[][]): readonly [number, number, number] {
  const a = mat.map((row) => [...row]);
  for (let sweep = 0; sweep < 18; sweep += 1) {
    let p = 0;
    let q = 1;
    let maxVal = Math.abs(a[0]![1]!);
    if (Math.abs(a[0]![2]!) > maxVal) {
      p = 0;
      q = 2;
      maxVal = Math.abs(a[0]![2]!);
    }
    if (Math.abs(a[1]![2]!) > maxVal) {
      p = 1;
      q = 2;
      maxVal = Math.abs(a[1]![2]!);
    }
    if (maxVal < 1e-12) break;
    const diff = a[q]![q]! - a[p]![p]!;
    const theta = Math.abs(diff) < 1e-15 ? Math.PI * 0.25 : 0.5 * Math.atan2(2 * a[p]![q]!, diff);
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const app = a[p]![p]!;
    const aqq = a[q]![q]!;
    const apq = a[p]![q]!;
    a[p]![p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    a[q]![q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    a[p]![q] = 0;
    a[q]![p] = 0;
    for (let k = 0; k < 3; k += 1) {
      if (k !== p && k !== q) {
        const akp = a[k]![p]!;
        const akq = a[k]![q]!;
        a[k]![p] = c * akp - s * akq;
        a[p]![k] = a[k]![p]!;
        a[k]![q] = s * akp + c * akq;
        a[q]![k] = a[k]![q]!;
      }
    }
  }
  const eigs = [Math.max(0, a[0]![0]!), Math.max(0, a[1]![1]!), Math.max(0, a[2]![2]!)].sort(
    (x, y) => x - y,
  );
  return [eigs[0]!, eigs[1]!, eigs[2]!];
}

function computePositionJacobian(chain: KinematicChainSpec, transforms: readonly Mat4[]): number[][] {
  const n = chain.joints.length;
  const ee = transforms[transforms.length - 1] ?? IDENTITY;
  const jx: number[] = [];
  const jy: number[] = [];
  const jz: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const spec = chain.joints[i]!;
    const parentT = mat4Mul(transforms[i]!, transformXyzRpy(spec.originXyz, spec.originRpy));
    const norm = Math.hypot(spec.axisXyz[0], spec.axisXyz[1], spec.axisXyz[2]) || 1;
    const ax = spec.axisXyz[0] / norm;
    const ay = spec.axisXyz[1] / norm;
    const az = spec.axisXyz[2] / norm;
    const zx = parentT[0][0] * ax + parentT[0][1] * ay + parentT[0][2] * az;
    const zy = parentT[1][0] * ax + parentT[1][1] * ay + parentT[1][2] * az;
    const zz = parentT[2][0] * ax + parentT[2][1] * ay + parentT[2][2] * az;
    const rx = ee[0][3] - parentT[0][3];
    const ry = ee[1][3] - parentT[1][3];
    const rz = ee[2][3] - parentT[2][3];
    jx.push(zy * rz - zz * ry);
    jy.push(zz * rx - zx * rz);
    jz.push(zx * ry - zy * rx);
  }
  return [jx, jy, jz];
}

function manipulabilityAndKappa(
  chain: KinematicChainSpec,
  transforms: readonly Mat4[],
): { readonly manipulability: number; readonly conditionNumber: number } {
  const n = chain.joints.length;
  if (n === 0) return { manipulability: 0, conditionNumber: 1e6 };
  const jac = computePositionJacobian(chain, transforms);
  const m = [0, 1, 2].map((r) =>
    [0, 1, 2].map((c) => {
      let s = 0;
      for (let k = 0; k < n; k += 1) s += jac[r]![k]! * jac[c]![k]!;
      return s;
    }),
  );
  const [l0, l1, l2] = symmetricEigenvalues3x3(m);
  const s0 = Math.sqrt(l0);
  const s1 = Math.sqrt(l1);
  const s2 = Math.sqrt(l2);
  if (n >= 3) {
    return {
      manipulability: s0 * s1 * s2,
      conditionNumber: Math.min(1e6, s0 > 1e-6 ? s2 / s0 : 1e6),
    };
  }
  if (n === 2) {
    return {
      manipulability: s1 * s2,
      conditionNumber: Math.min(1e6, s1 > 1e-6 ? s2 / s1 : 1e6),
    };
  }
  return { manipulability: s2, conditionNumber: s2 > 1e-6 ? 1 : 1e6 };
}

export function computeLinkPositions(
  chain: KinematicChainSpec,
  joints: JointPositions,
): readonly (readonly [number, number, number])[] {
  const q = chain.joints.map((spec) => joints[spec.name] ?? 0);
  return forwardTransforms(chain, q).map((t) => [t[0][3], t[1][3], t[2][3]] as const);
}

export function solveFk(chain: KinematicChainSpec, joints: JointPositions): Pose {
  const q = chain.joints.map((spec) => joints[spec.name] ?? 0);
  const transforms = forwardTransforms(chain, q);
  return mat4ToPose(transforms[transforms.length - 1] ?? IDENTITY);
}

function segmentDistance(
  p1: readonly [number, number, number],
  q1: readonly [number, number, number],
  p2: readonly [number, number, number],
  q2: readonly [number, number, number],
): number {
  const d1x = q1[0] - p1[0];
  const d1y = q1[1] - p1[1];
  const d1z = q1[2] - p1[2];
  const d2x = q2[0] - p2[0];
  const d2y = q2[1] - p2[1];
  const d2z = q2[2] - p2[2];
  const rx = p1[0] - p2[0];
  const ry = p1[1] - p2[1];
  const rz = p1[2] - p2[2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  let s = 0;
  let t = 0;
  const eps = 1e-12;
  if (a <= eps && e <= eps) return Math.hypot(rx, ry, rz);
  if (a <= eps) {
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= eps) {
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > eps ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }
  return Math.hypot(
    p1[0] + d1x * s - (p2[0] + d2x * t),
    p1[1] + d1y * s - (p2[1] + d2y * t),
    p1[2] + d1z * s - (p2[2] + d2z * t),
  );
}

export function computeClearance(
  chain: KinematicChainSpec,
  joints: JointPositions,
  clearanceThresholdM = 0.02,
): ClearanceReport {
  const pts = computeLinkPositions(chain, joints);
  const linkNames = [chain.baseLink, ...chain.joints.map((j) => j.childLink)];
  const segments: {
    readonly link: string;
    readonly a: readonly [number, number, number];
    readonly b: readonly [number, number, number];
  }[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 1e-5) {
      segments.push({ link: linkNames[i + 1] ?? `link_${i + 1}`, a, b });
    }
  }
  if (segments.length < 3) {
    const safeM = Math.max(getChainMaxReachM(chain), 0.5);
    return { minClearanceM: safeM, minClearanceMm: safeM * 1000, closestPair: null, colliding: false };
  }
  let best = Number.POSITIVE_INFINITY;
  let pair: readonly [string, string] | null = null;
  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 2; j < segments.length; j += 1) {
      const dist = segmentDistance(segments[i]!.a, segments[i]!.b, segments[j]!.a, segments[j]!.b);
      if (dist < best) {
        best = dist;
        pair = [segments[i]!.link, segments[j]!.link];
      }
    }
  }
  return {
    minClearanceM: best,
    minClearanceMm: best * 1000,
    closestPair: pair,
    colliding: clearanceThresholdM > 0 && best < clearanceThresholdM,
  };
}

export function checkSelfCollision(
  chain: KinematicChainSpec,
  joints: JointPositions,
  clearanceM = 0.02,
): boolean {
  return computeClearance(chain, joints, clearanceM).colliding;
}

export function analyzePose(chain: KinematicChainSpec, joints: JointPositions): PoseDiagnostics {
  const q = chain.joints.map((spec) => joints[spec.name] ?? 0);
  const transforms = forwardTransforms(chain, q);
  const pose = mat4ToPose(transforms[transforms.length - 1] ?? IDENTITY);
  const { manipulability, conditionNumber } = manipulabilityAndKappa(chain, transforms);
  const clearance = computeClearance(chain, joints);
  const margins = chain.joints.map((spec, idx) =>
    Math.min(q[idx]! - spec.limit.lowerRad, spec.limit.upperRad - q[idx]!),
  );
  return {
    pose,
    manipulability,
    conditionNumber,
    nearSingularity: conditionNumber >= 20,
    clearance,
    minLimitMarginRad: margins.length > 0 ? Math.min(...margins) : 0,
  };
}

function solveLinear3x3(a: number[][], b: number[]): readonly [number, number, number] | null {
  const m = a.map((row, idx) => [...row, b[idx] ?? 0]);
  for (let col = 0; col < 3; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < 3; r += 1) {
      if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(m[pivot]![col]!) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = m[col]!;
      m[col] = m[pivot]!;
      m[pivot] = tmp;
    }
    const pivVal = m[col]![col]!;
    for (let r = col + 1; r < 3; r += 1) {
      const factor = m[r]![col]! / pivVal;
      for (let c = col; c < 4; c += 1) {
        m[r]![c] = m[r]![c]! - factor * m[col]![c]!;
      }
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r -= 1) {
    let rhs = m[r]![3]!;
    for (let c = r + 1; c < 3; c += 1) rhs -= m[r]![c]! * x[c]!;
    x[r] = rhs / m[r]![r]!;
  }
  return [x[0]!, x[1]!, x[2]!];
}

export function solveIk(
  chain: KinematicChainSpec,
  target: Pick<Pose, "x" | "y" | "z">,
  initialJoints?: JointPositions,
  options?: {
    readonly toleranceM?: number;
    readonly maxIterations?: number;
    readonly damping?: number;
    readonly avoidCollision?: boolean;
  },
): IkSolveResult {
  const startMs = typeof performance !== "undefined" ? performance.now() : Date.now();
  const tol = options?.toleranceM ?? 0.002;
  const maxIter = options?.maxIterations ?? 80;
  const damping = options?.damping ?? 0.05;
  const avoidCollision = options?.avoidCollision ?? true;
  const n = chain.joints.length;

  const q = chain.joints.map((spec) => {
    const raw = initialJoints?.[spec.name] ?? 0.5 * (spec.limit.lowerRad + spec.limit.upperRad);
    return Math.max(spec.limit.lowerRad, Math.min(spec.limit.upperRad, raw));
  });

  const lamSq = damping * damping;
  let iterations = 0;

  for (let iter = 1; iter <= maxIter; iter += 1) {
    iterations = iter;
    const transforms = forwardTransforms(chain, q);
    const ee = transforms[transforms.length - 1] ?? IDENTITY;
    const ex = target.x - ee[0][3];
    const ey = target.y - ee[1][3];
    const ez = target.z - ee[2][3];
    if (Math.hypot(ex, ey, ez) <= tol) break;

    const rows = computePositionJacobian(chain, transforms);
    const jjt = [0, 1, 2].map((r) =>
      [0, 1, 2].map((c) => {
        let sum = r === c ? lamSq : 0;
        for (let k = 0; k < n; k += 1) sum += rows[r]![k]! * rows[c]![k]!;
        return sum;
      }),
    );

    const y = solveLinear3x3(jjt, [ex, ey, ez]);
    if (y === null) break;

    let stepSq = 0;
    for (let k = 0; k < n; k += 1) {
      const delta = Math.max(
        -0.35,
        Math.min(0.35, rows[0]![k]! * y[0] + rows[1]![k]! * y[1] + rows[2]![k]! * y[2]),
      );
      const lim = chain.joints[k]!.limit;
      q[k] = Math.max(lim.lowerRad, Math.min(lim.upperRad, q[k]! + delta));
      stepSq += delta * delta;
    }
    if (stepSq < 1e-12) break;
  }

  const finalJoints: Record<string, number> = {};
  for (let i = 0; i < n; i += 1) {
    finalJoints[chain.joints[i]!.name] = Number(q[i]!.toFixed(5));
  }
  const diag = analyzePose(chain, finalJoints);
  const posErr = Math.hypot(
    target.x - diag.pose.x,
    target.y - diag.pose.y,
    target.z - diag.pose.z,
  );
  const converged = posErr <= tol && (!avoidCollision || !diag.clearance.colliding);
  const endMs = typeof performance !== "undefined" ? performance.now() : Date.now();

  let reason: string | null = null;
  if (posErr > tol) {
    reason = `Pose unreachable (residual error ${(posErr * 1000).toFixed(1)} mm)`;
  } else if (avoidCollision && diag.clearance.colliding) {
    reason = `Self-collision detected (clearance ${diag.clearance.minClearanceMm.toFixed(1)} mm)`;
  }

  return {
    converged,
    reachable: converged,
    selfCollision: diag.clearance.colliding,
    joints: finalJoints,
    achievedPose: diag.pose,
    positionErrorM: posErr,
    iterations,
    solveTimeMs: Math.max(0.01, endMs - startMs),
    manipulability: diag.manipulability,
    conditionNumber: diag.conditionNumber,
    minClearanceMm: diag.clearance.minClearanceMm,
    reason,
  };
}

function evalSCurve7Seg(tau: number, duration: number): readonly [number, number, number, number] {
  if (duration <= 0) return [1, 0, 0, 0];
  const tj = duration / 8;
  const vPeak = 1.6 / duration;
  const aPeak = 6.4 / (duration * duration);
  const jPeak = 51.2 / (duration * duration * duration);
  const t = Math.max(0, Math.min(duration, tau));

  const s1End = (1 / 6) * aPeak * tj * tj;
  const v1End = 0.5 * aPeak * tj;
  const s2End = s1End + v1End * tj + 0.5 * aPeak * tj * tj;
  const v2End = v1End + aPeak * tj;
  const s3End = s2End + v2End * tj + 0.5 * aPeak * tj * tj - (1 / 6) * jPeak * tj ** 3;
  const s4End = s3End + vPeak * (2 * tj);

  if (t <= tj) {
    return [(1 / 6) * jPeak * t ** 3, 0.5 * jPeak * t * t, jPeak * t, jPeak];
  }
  if (t <= 2 * tj) {
    const dt = t - tj;
    return [s1End + v1End * dt + 0.5 * aPeak * dt * dt, v1End + aPeak * dt, aPeak, 0];
  }
  if (t <= 3 * tj) {
    const dt = t - 2 * tj;
    return [
      s2End + v2End * dt + 0.5 * aPeak * dt * dt - (1 / 6) * jPeak * dt ** 3,
      v2End + aPeak * dt - 0.5 * jPeak * dt * dt,
      aPeak - jPeak * dt,
      -jPeak,
    ];
  }
  if (t <= 5 * tj) {
    const dt = t - 3 * tj;
    return [s3End + vPeak * dt, vPeak, 0, 0];
  }
  if (t <= 6 * tj) {
    const dt = t - 5 * tj;
    return [
      s4End + vPeak * dt - (1 / 6) * jPeak * dt ** 3,
      vPeak - 0.5 * jPeak * dt * dt,
      -jPeak * dt,
      -jPeak,
    ];
  }
  if (t <= 7 * tj) {
    const dt = t - 6 * tj;
    const s5End = s4End + vPeak * tj - (1 / 6) * jPeak * tj ** 3;
    const v5End = vPeak - 0.5 * jPeak * tj * tj;
    return [s5End + v5End * dt - 0.5 * aPeak * dt * dt, v5End - aPeak * dt, -aPeak, 0];
  }
  const rem = duration - t;
  return [1 - (1 / 6) * jPeak * rem ** 3, 0.5 * jPeak * rem * rem, -jPeak * rem, jPeak];
}

export function analyzeTrajectory(
  chain: KinematicChainSpec,
  trajectory: PlannedTrajectory,
): MotionAnalysisReport {
  const dof = chain.joints.length;
  const maxV = Array<number>(dof).fill(0);
  const maxA = Array<number>(dof).fill(0);
  const maxJ = Array<number>(dof).fill(0);
  const maxT = Array<number>(dof).fill(0);
  const minMargin = Array<number>(dof).fill(Number.POSITIVE_INFINITY);

  let minManip = Number.POSITIVE_INFINITY;
  let maxKappa = 0;
  let worstSingT = 0;
  let minClearMm = Number.POSITIVE_INFINITY;
  let closestPair: readonly [string, string] | null = null;

  for (const pt of trajectory.points) {
    const map: Record<string, number> = {};
    for (let k = 0; k < dof; k += 1) {
      map[chain.joints[k]!.name] = pt.positions[k] ?? 0;
    }
    const diag = analyzePose(chain, map);
    if (diag.manipulability < minManip) minManip = diag.manipulability;
    if (diag.conditionNumber > maxKappa) {
      maxKappa = diag.conditionNumber;
      worstSingT = pt.timeS;
    }
    if (diag.clearance.minClearanceMm < minClearMm) {
      minClearMm = diag.clearance.minClearanceMm;
      closestPair = diag.clearance.closestPair;
    }

    for (let k = 0; k < dof; k += 1) {
      const lim = chain.joints[k]!.limit;
      maxV[k] = Math.max(maxV[k]!, Math.abs(pt.velocities[k] ?? 0) / lim.maxVelocityRadS);
      maxA[k] = Math.max(maxA[k]!, Math.abs(pt.accelerations[k] ?? 0) / lim.maxAccelerationRadS2);
      maxJ[k] = Math.max(maxJ[k]!, Math.abs(pt.jerks[k] ?? 0) / lim.maxJerkRadS3);
      maxT[k] = Math.max(maxT[k]!, Math.abs(pt.torquesNm[k] ?? 0) / lim.maxEffortNm);
      const pos = pt.positions[k] ?? 0;
      minMargin[k] = Math.min(minMargin[k]!, Math.min(pos - lim.lowerRad, lim.upperRad - pos));
    }
  }

  const jointSummaries: JointUsageSummary[] = chain.joints.map((spec, k) => ({
    jointName: spec.name,
    maxVelocityRatio: maxV[k]!,
    maxAccelerationRatio: maxA[k]!,
    maxJerkRatio: maxJ[k]!,
    maxTorqueRatio: maxT[k]!,
    minLimitMarginRad: minMargin[k]!,
  }));

  const worstMargin = minMargin.length > 0 ? Math.min(...minMargin) : 0;
  const peakV = maxV.length > 0 ? Math.max(...maxV) : 0;
  const peakA = maxA.length > 0 ? Math.max(...maxA) : 0;
  const peakJ = maxJ.length > 0 ? Math.max(...maxJ) : 0;
  const peakT = maxT.length > 0 ? Math.max(...maxT) : 0;

  const limitStatus: GateStatus =
    worstMargin < -1e-5 ? "fail" : worstMargin < 0.05 ? "warn" : "pass";
  const clearStatus: GateStatus =
    minClearMm < 20 ? "fail" : minClearMm < 35 ? "warn" : "pass";
  const singStatus: GateStatus =
    maxKappa >= 50 ? "fail" : maxKappa >= 15 ? "warn" : "pass";
  const dynMax = Math.max(peakV, peakA, peakT);
  const dynStatus: GateStatus = dynMax > 1.001 ? "fail" : dynMax >= 0.75 ? "warn" : "pass";

  const gates: PreFlightGate[] = [
    {
      name: "Eklem Limitleri",
      status: limitStatus,
      metric: `marj ${(worstMargin * (180 / Math.PI)).toFixed(1)}°`,
      threshold: ">= 0.0°",
      detail: "Tüm eklemler tanımlı açı zarfı içindedir.",
    },
    {
      name: "Öz-Çarpışma",
      status: clearStatus,
      metric: `${minClearMm.toFixed(1)} mm`,
      threshold: ">= 20.0 mm",
      detail: closestPair ? `${closestPair[0]} ↔ ${closestPair[1]}` : "Çarpışma riski yok.",
    },
    {
      name: "Tekillik (κ)",
      status: singStatus,
      metric: `κ = ${maxKappa.toFixed(1)}`,
      threshold: "< 50.0",
      detail: `En kritik kare t=${worstSingT.toFixed(2)}s (μ_min=${minManip.toFixed(3)})`,
    },
    {
      name: "Jerk / Tork",
      status: dynStatus,
      metric: `${(peakT * 100).toFixed(1)}% τ`,
      threshold: "<= 100%",
      detail: `v=${(peakV * 100).toFixed(0)}% a=${(peakA * 100).toFixed(0)}% j=${(peakJ * 100).toFixed(0)}%`,
    },
  ];

  const statuses = new Set(gates.map((g) => g.status));
  const status: GateStatus = statuses.has("fail")
    ? "fail"
    : statuses.has("warn")
      ? "warn"
      : "pass";

  return {
    passed: status !== "fail",
    status,
    durationS: trajectory.durationS,
    frameCount: trajectory.points.length,
    sampleRateHz: trajectory.sampleRateHz,
    minManipulability: Number.isFinite(minManip) ? minManip : 0,
    maxConditionNumber: maxKappa,
    worstSingularityTimeS: worstSingT,
    minClearanceMm: Number.isFinite(minClearMm) ? minClearMm : 0,
    closestLinkPair: closestPair,
    peakVelocityRatio: peakV,
    peakAccelerationRatio: peakA,
    peakJerkRatio: peakJ,
    peakTorqueRatio: peakT,
    jointSummaries,
    gates,
  };
}

export function planTrajectory(
  chain: KinematicChainSpec,
  waypoints: readonly JointPositions[],
  options?: {
    readonly profile?: MotionProfile;
    readonly space?: PlanningSpace;
    readonly maxSpeed?: number;
    readonly maxJerkScale?: number;
    readonly dtS?: number;
    readonly avoidCollision?: boolean;
  },
): TrajectoryPlanOutcome {
  const profile: MotionProfile = options?.profile ?? "s_curve";
  const space: PlanningSpace = options?.space ?? "joint";
  const maxSpeed = options?.maxSpeed ?? 0.65;
  const maxJerkScale = options?.maxJerkScale ?? 0.85;
  const dtS = options?.dtS ?? 0.02;
  const avoidCollision = options?.avoidCollision ?? true;
  const inertia = 0.08;

  if (waypoints.length < 2) {
    return { ok: false, code: "input", reason: "Record at least 2 waypoints to plan a trajectory." };
  }
  if (!Number.isFinite(maxSpeed) || maxSpeed <= 0 || maxSpeed > 1) {
    return { ok: false, code: "limit", reason: "maxSpeed must be within (0, 1]." };
  }

  const ordered: number[][] = [];
  for (let w = 0; w < waypoints.length; w += 1) {
    const wp = waypoints[w]!;
    const row: number[] = [];
    for (const spec of chain.joints) {
      const val = wp[spec.name];
      if (val === undefined || !Number.isFinite(val)) {
        return { ok: false, code: "input", reason: `Waypoint #${w + 1} missing joint "${spec.name}".` };
      }
      if (val < spec.limit.lowerRad - 1e-6 || val > spec.limit.upperRad + 1e-6) {
        return {
          ok: false,
          code: "limit",
          reason: `Waypoint #${w + 1} violates ${spec.name} limit [${spec.limit.lowerRad.toFixed(2)}, ${spec.limit.upperRad.toFixed(2)}].`,
        };
      }
      row.push(val);
    }
    if (avoidCollision && checkSelfCollision(chain, wp)) {
      return { ok: false, code: "collision", reason: `Waypoint #${w + 1} is in self-collision.` };
    }
    ordered.push(row);
  }

  const points: TrajectoryPoint[] = [];
  let currentTime = 0;
  let maxVel = 0;
  let maxAcc = 0;
  let maxJerk = 0;
  let maxTorque = 0;

  for (let seg = 0; seg < ordered.length - 1; seg += 1) {
    const q0 = ordered[seg]!;
    const q1 = ordered[seg + 1]!;
    const deltas = q0.map((v, k) => q1[k]! - v);

    let segDuration = dtS;
    for (let k = 0; k < chain.joints.length; k += 1) {
      const dq = Math.abs(deltas[k]!);
      if (dq <= 1e-9) continue;
      const lim = chain.joints[k]!.limit;
      const vLim = lim.maxVelocityRadS * maxSpeed;
      const aLim = Math.min(lim.maxAccelerationRadS2, lim.maxEffortNm / inertia);
      const jLim = lim.maxJerkRadS3 * maxJerkScale;
      if (profile === "s_curve") {
        segDuration = Math.max(
          segDuration,
          (1.6 * dq) / vLim,
          Math.sqrt((6.4 * dq) / aLim),
          Math.cbrt((51.2 * dq) / jLim),
        );
      } else if (profile === "smooth") {
        segDuration = Math.max(
          segDuration,
          (1.875 * dq) / vLim,
          Math.sqrt((5.773502692 * dq) / aLim),
          Math.cbrt((60 * dq) / jLim),
        );
      } else {
        segDuration = Math.max(
          segDuration,
          ((4 / 3) * dq) / vLim,
          Math.sqrt(((16 / 3) * dq) / aLim),
        );
      }
    }

    const steps = Math.max(1, Math.ceil(segDuration / dtS));
    const qDur = steps * dtS;
    const startStep = seg === 0 ? 0 : 1;

    for (let step = startStep; step <= steps; step += 1) {
      const tau = step * dtS;
      let s: number;
      let ds: number;
      let d2s: number;
      let d3s: number;

      if (profile === "s_curve") {
        [s, ds, d2s, d3s] = evalSCurve7Seg(tau, qDur);
      } else if (profile === "smooth") {
        const u = Math.max(0, Math.min(1, tau / qDur));
        const u2 = u * u;
        const u3 = u2 * u;
        const u4 = u3 * u;
        const u5 = u4 * u;
        s = 10 * u3 - 15 * u4 + 6 * u5;
        ds = (30 * u2 - 60 * u3 + 30 * u4) / qDur;
        d2s = (60 * u - 180 * u2 + 120 * u3) / (qDur * qDur);
        d3s = (60 - 360 * u + 360 * u2) / (qDur * qDur * qDur);
      } else {
        const ta = qDur * 0.25;
        const vPeak = 1 / (qDur * 0.75);
        const aMag = vPeak / ta;
        if (tau <= ta) {
          s = 0.5 * aMag * tau * tau;
          ds = aMag * tau;
          d2s = aMag;
          d3s = 0;
        } else if (tau < qDur - ta) {
          s = 0.5 * aMag * ta * ta + vPeak * (tau - ta);
          ds = vPeak;
          d2s = 0;
          d3s = 0;
        } else {
          const rem = qDur - tau;
          s = 1 - 0.5 * aMag * rem * rem;
          ds = aMag * rem;
          d2s = -aMag;
          d3s = 0;
        }
      }

      const positions = deltas.map((d, k) => q0[k]! + d * s);
      const velocities = deltas.map((d) => d * ds);
      const accelerations = deltas.map((d) => d * d2s);
      const jerks = deltas.map((d) => d * d3s);
      const torquesNm = accelerations.map((a) => inertia * a);

      const sampleMap: Record<string, number> = {};
      for (let k = 0; k < chain.joints.length; k += 1) {
        sampleMap[chain.joints[k]!.name] = positions[k]!;
      }
      const diag = analyzePose(chain, sampleMap);
      if (avoidCollision && diag.clearance.colliding) {
        return {
          ok: false,
          code: "collision",
          reason: `Self-collision detected along trajectory at t=${(currentTime + tau).toFixed(2)}s (${diag.clearance.minClearanceMm.toFixed(1)} mm).`,
        };
      }

      for (const v of velocities) maxVel = Math.max(maxVel, Math.abs(v));
      for (const a of accelerations) maxAcc = Math.max(maxAcc, Math.abs(a));
      for (const j of jerks) maxJerk = Math.max(maxJerk, Math.abs(j));
      for (const t of torquesNm) maxTorque = Math.max(maxTorque, Math.abs(t));

      points.push({
        timeS: Number((currentTime + tau).toFixed(4)),
        positions,
        velocities,
        accelerations,
        jerks,
        torquesNm,
        manipulability: diag.manipulability,
        conditionNumber: diag.conditionNumber,
        minClearanceMm: diag.clearance.minClearanceMm,
      });
    }
    currentTime += qDur;
  }

  const trajectory: PlannedTrajectory = {
    jointNames: chain.joints.map((j) => j.name),
    dtS,
    sampleRateHz: Math.round(1 / dtS),
    profile,
    space,
    durationS: Number(currentTime.toFixed(4)),
    maxVelocityRadS: maxVel,
    maxAccelerationRadS2: maxAcc,
    maxJerkRadS3: maxJerk,
    maxTorqueNm: maxTorque,
    points,
  };
  const report = analyzeTrajectory(chain, trajectory);

  return { ok: true, trajectory, report };
}

/**
 * Generates clean HIYELX-branded Python motion & pre-flight verification code.
 */
export function generateMotionPythonCode(
  chain: KinematicChainSpec,
  waypoints: readonly JointPositions[],
  profile: MotionProfile,
  maxSpeed: number,
  space: PlanningSpace = "joint",
): string {
  if (space === "cartesian") {
    const poseLines = waypoints.map((wp, idx) => {
      const p = solveFk(chain, wp);
      return `    Pose(${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)}, roll=${p.roll.toFixed(2)}, pitch=${p.pitch.toFixed(2)}, yaw=${p.yaw.toFixed(2)}),  # WP${idx + 1}`;
    });
    return [
      '"""Generated by HIYELX Studio Kinematics & Motion Lab (v1.0 Pro)."""',
      "from hiyelx.kinematics import HIYELXSolver, Pose",
      "from hiyelx.motion import HIYELXMotionPlanner",
      "",
      'solver = HIYELXSolver.from_project("hiyelx.yaml")',
      "planner = HIYELXMotionPlanner(solver, dt_s=0.02)  # 50 Hz deterministic",
      "",
      "poses = [",
      ...poseLines,
      "]",
      "",
      "trajectory = planner.plan_cartesian_path(",
      "    poses,",
      `    profile="${profile}",`,
      `    max_speed=${maxSpeed.toFixed(2)},`,
      "    avoid_collision=True,",
      ")",
      "report = planner.analyze(trajectory)",
      'assert report.passed, f"Pre-flight gate failed: {report.gates}"',
      "",
    ].join("\n");
  }

  const wpLines = waypoints.map((wp, idx) => {
    const entries = chain.joints
      .map((j) => `"${j.name}": ${(wp[j.name] ?? 0).toFixed(4)}`)
      .join(", ");
    return `    JointTarget({${entries}}),  # WP${idx + 1}`;
  });

  return [
    '"""Generated by HIYELX Studio Kinematics & Motion Lab (v1.0 Pro)."""',
    "from hiyelx.kinematics import HIYELXSolver, JointTarget",
    "from hiyelx.motion import HIYELXMotionPlanner",
    "",
    'solver = HIYELXSolver.from_project("hiyelx.yaml")',
    "planner = HIYELXMotionPlanner(solver, dt_s=0.02)  # 50 Hz deterministic",
    "",
    "waypoints = [",
    ...wpLines,
    "]",
    "",
    "trajectory = planner.plan_path(",
    "    waypoints,",
    `    profile="${profile}",`,
    `    max_speed=${maxSpeed.toFixed(2)},`,
    "    max_jerk_scale=0.85,",
    "    avoid_collision=True,",
    ")",
    "report = planner.analyze(trajectory)",
    'assert report.passed, f"Pre-flight gate failed: {report.gates}"',
    "",
  ].join("\n");
}
