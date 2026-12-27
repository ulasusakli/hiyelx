import type { LiveMachineState } from "@hiyelx/api-client";
import type { KinematicChainSpec } from "@hiyelx/kinematics-engine";

export type TransitionEasing = "ease-out" | "quintic" | "linear";

export interface IncomingSdkJointDiff {
  readonly targetJoints: Record<string, number>;
  readonly changed: boolean;
  readonly maxDeltaRad: number;
}

export interface AdaptiveSdkTransition {
  readonly durationMs: number;
  readonly easing: TransitionEasing;
}

/**
 * Evaluates a normalized easing curve on `[0, 1]`.
 * - `"linear"`: constant velocity chase for high-frequency streamed trajectories (zero stutter).
 * - `"quintic"`: minimum-jerk S-curve (`10t³ - 15t⁴ + 6t⁵`) for smooth discrete pose transitions.
 * - `"ease-out"`: cubic ease-out fallback.
 */
export function evaluateEasing(progress01: number, easing: TransitionEasing = "ease-out"): number {
  const t = Math.max(0, Math.min(1, progress01));
  if (easing === "linear") return t;
  if (easing === "quintic") return t * t * t * (10 + t * (-15 + 6 * t));
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Selects optimal 60 FPS interpolation parameters from live SDK inter-arrival timing:
 * - Streaming updates (`dtMs < 160 ms`) use continuous linear chase to eliminate stop-start jerk.
 * - Discrete single-pose jumps (`dtMs >= 160 ms`) use a displacement-scaled quintic S-curve.
 */
export function computeAdaptiveSdkTransition(
  dtMs: number,
  maxDeltaRad: number,
): AdaptiveSdkTransition {
  if (Number.isFinite(dtMs) && dtMs > 0 && dtMs < 160) {
    return {
      durationMs: Math.min(95, Math.max(36, Math.round(dtMs * 1.15))),
      easing: "linear",
    };
  }
  const maxDeltaDeg = (Math.max(0, maxDeltaRad) * 180) / Math.PI;
  return {
    durationMs: Math.min(1100, Math.max(340, Math.round(maxDeltaDeg * 8))),
    easing: "quintic",
  };
}

const CANONICAL_JOINT_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ["joint_1", "shoulder_pan", "arm_joint_1"],
  ["joint_2", "shoulder_lift", "arm_joint_2"],
  ["joint_3", "elbow_flex", "arm_joint_3"],
  ["joint_4", "wrist_roll", "arm_joint_4"],
  ["joint_5", "wrist_pitch", "wrist_flex", "arm_joint_5"],
  ["joint_6", "wrist_yaw", "arm_joint_6"],
];

function lookupJointAliasValue(
  jointName: string,
  extRad: Readonly<Record<string, number>>,
): number | undefined {
  for (const group of CANONICAL_JOINT_ALIAS_GROUPS) {
    if (!group.includes(jointName)) continue;
    for (const candidate of group) {
      if (candidate === jointName) continue;
      const val = extRad[candidate];
      if (val !== undefined && Number.isFinite(val)) {
        return val;
      }
    }
  }
  return undefined;
}

/**
 * Maps an incoming `LiveMachineState` snapshot onto the active `KinematicChainSpec`'s
 * joints, clamping to mechanical joint limits and detecting whether any joint actually
 * moved beyond `1e-5 rad` (so world-object-only updates never disturb stationary joints).
 *
 * Also reconciles canonical alias pairs (`joint_1..joint_6` <-> `shoulder_pan..wrist_yaw`,
 * `wrist_flex` <-> `wrist_pitch`) so older StudioHost builds that appended solver joint
 * names alongside Studio's synced names still drive Operate smoothly.
 */
export function extractIncomingSdkJoints(
  chain: KinematicChainSpec,
  currentJoints: Readonly<Record<string, number>>,
  liveState: LiveMachineState,
): IncomingSdkJointDiff {
  const targetJoints: Record<string, number> = { ...currentJoints };
  const extRad = liveState.joint_positions_rad;
  const extNames = liveState.joint_names;
  let maxDeltaRad = 0;

  // Detect legacy split-key state where exact keys stayed frozen at 0 while canonical alias keys moved.
  const allExactZero = chain.joints.every((joint) => {
    const exact = extRad[joint.name];
    return exact === undefined || Math.abs(exact) < 1e-6;
  });
  const hasMovedAlias =
    allExactZero &&
    chain.joints.some((joint) => {
      const aliasVal = lookupJointAliasValue(joint.name, extRad);
      return aliasVal !== undefined && Math.abs(aliasVal) > 1e-5;
    });

  chain.joints.forEach((joint, idx) => {
    const exact = extRad[joint.name];
    const aliasVal = lookupJointAliasValue(joint.name, extRad);
    const byIndexName = extNames[idx];
    const fallback = byIndexName !== undefined ? extRad[byIndexName] : undefined;
    const incoming =
      hasMovedAlias && aliasVal !== undefined
        ? aliasVal
        : exact !== undefined
          ? exact
          : aliasVal !== undefined
            ? aliasVal
            : fallback;
    if (incoming !== undefined && Number.isFinite(incoming)) {
      const clamped = Math.max(joint.limit.lowerRad, Math.min(joint.limit.upperRad, incoming));
      const prev = currentJoints[joint.name] ?? 0;
      const delta = Math.abs(clamped - prev);
      if (delta > maxDeltaRad) {
        maxDeltaRad = delta;
      }
      targetJoints[joint.name] = clamped;
    }
  });

  return {
    targetJoints,
    changed: maxDeltaRad > 1e-5,
    maxDeltaRad,
  };
}

/**
 * Evaluates eased joint interpolation between two joint angle maps.
 */
export function interpolateJointMaps(
  from: Readonly<Record<string, number>>,
  to: Readonly<Record<string, number>>,
  progress01: number,
  easing: TransitionEasing = "ease-out",
): Record<string, number> {
  const eased = evaluateEasing(progress01, easing);
  const out: Record<string, number> = {};
  for (const [name, targetVal] of Object.entries(to)) {
    const startVal = from[name] ?? targetVal;
    out[name] = startVal + (targetVal - startVal) * eased;
  }
  return out;
}

function shouldAnimateInBrowser(): boolean {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
    return false;
  }
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) {
    return false;
  }
  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return false;
  }
  return true;
}

/**
 * Smoothly glides 3D robot joints toward an incoming Python SDK target pose via
 * `requestAnimationFrame`. Falls back to immediate application under JSDOM /
 * reduced-motion so automated tests stay deterministic.
 */
export function animateJointTransition(options: {
  readonly from: Readonly<Record<string, number>>;
  readonly to: Readonly<Record<string, number>>;
  readonly durationMs?: number;
  readonly easing?: TransitionEasing;
  readonly onUpdate: (joints: Record<string, number>) => void;
  readonly onComplete?: () => void;
}): () => void {
  const { from, to, durationMs = 220, easing = "ease-out", onUpdate, onComplete } = options;
  if (durationMs <= 0 || !shouldAnimateInBrowser()) {
    onUpdate({ ...to });
    onComplete?.();
    return () => {};
  }

  let cancelled = false;
  let rafId = 0;
  const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();

  const step = (now: number) => {
    if (cancelled) return;
    const elapsed = Math.max(0, now - startTime);
    const progress = Math.min(1, elapsed / durationMs);
    onUpdate(interpolateJointMaps(from, to, progress, easing));
    if (progress < 1) {
      rafId = window.requestAnimationFrame(step);
    } else {
      onComplete?.();
    }
  };

  rafId = window.requestAnimationFrame(step);

  return () => {
    cancelled = true;
    if (rafId !== 0 && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(rafId);
    }
  };
}

/**
 * Smoothly animates a scalar actuator value (e.g. gripper jaw aperture) at 60 FPS.
 */
export function animateScalarTransition(options: {
  readonly from: number;
  readonly to: number;
  readonly durationMs?: number;
  readonly easing?: TransitionEasing;
  readonly onUpdate: (value: number) => void;
  readonly onComplete?: () => void;
}): () => void {
  const { from, to, durationMs = 180, easing = "quintic", onUpdate, onComplete } = options;
  if (durationMs <= 0 || Math.abs(to - from) < 1e-6 || !shouldAnimateInBrowser()) {
    onUpdate(to);
    onComplete?.();
    return () => {};
  }

  let cancelled = false;
  let rafId = 0;
  const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();

  const step = (now: number) => {
    if (cancelled) return;
    const elapsed = Math.max(0, now - startTime);
    const progress = Math.min(1, elapsed / durationMs);
    const eased = evaluateEasing(progress, easing);
    onUpdate(from + (to - from) * eased);
    if (progress < 1) {
      rafId = window.requestAnimationFrame(step);
    } else {
      onComplete?.();
    }
  };

  rafId = window.requestAnimationFrame(step);

  return () => {
    cancelled = true;
    if (rafId !== 0 && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(rafId);
    }
  };
}

/**
 * Smoothly animates a planar 2D mobile base `(x, y, theta)` using shortest-arc yaw interpolation.
 */
export function animateBasePoseTransition(options: {
  readonly from: { readonly x: number; readonly y: number; readonly theta: number };
  readonly to: { readonly x: number; readonly y: number; readonly theta: number };
  readonly durationMs?: number;
  readonly easing?: TransitionEasing;
  readonly onUpdate: (pose: { readonly x: number; readonly y: number; readonly theta: number }) => void;
  readonly onComplete?: () => void;
}): () => void {
  const { from, to, durationMs = 240, easing = "quintic", onUpdate, onComplete } = options;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dtheta = ((((to.theta - from.theta + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  if (
    durationMs <= 0 ||
    (Math.hypot(dx, dy) < 1e-5 && Math.abs(dtheta) < 1e-5) ||
    !shouldAnimateInBrowser()
  ) {
    onUpdate({ x: to.x, y: to.y, theta: to.theta });
    onComplete?.();
    return () => {};
  }

  let cancelled = false;
  let rafId = 0;
  const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();

  const step = (now: number) => {
    if (cancelled) return;
    const elapsed = Math.max(0, now - startTime);
    const progress = Math.min(1, elapsed / durationMs);
    const eased = evaluateEasing(progress, easing);
    onUpdate({
      x: from.x + dx * eased,
      y: from.y + dy * eased,
      theta: from.theta + dtheta * eased,
    });
    if (progress < 1) {
      rafId = window.requestAnimationFrame(step);
    } else {
      onComplete?.();
    }
  };

  rafId = window.requestAnimationFrame(step);

  return () => {
    cancelled = true;
    if (rafId !== 0 && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(rafId);
    }
  };
}
