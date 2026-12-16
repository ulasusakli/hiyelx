import type { LiveMachineState } from "@hiyelx/api-client";
import type { KinematicChainSpec } from "@hiyelx/kinematics-engine";

export interface IncomingSdkJointDiff {
  readonly targetJoints: Record<string, number>;
  readonly changed: boolean;
  readonly maxDeltaRad: number;
}

/**
 * Maps an incoming `LiveMachineState` snapshot onto the active `KinematicChainSpec`'s
 * joints, clamping to mechanical joint limits and detecting whether any joint actually
 * moved beyond `1e-5 rad` (so world-object-only updates never disturb stationary joints).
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

  chain.joints.forEach((joint, idx) => {
    const exact = extRad[joint.name];
    const byIndexName = extNames[idx];
    const fallback = byIndexName !== undefined ? extRad[byIndexName] : undefined;
    const incoming = exact !== undefined ? exact : fallback;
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
 * Evaluates cubic ease-out joint interpolation between two joint angle maps.
 */
export function interpolateJointMaps(
  from: Readonly<Record<string, number>>,
  to: Readonly<Record<string, number>>,
  progress01: number,
): Record<string, number> {
  const t = Math.max(0, Math.min(1, progress01));
  const eased = 1 - Math.pow(1 - t, 3);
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
 * Smoothly glides 3D robot joints toward an incoming Python SDK target pose over
 * ~220 ms using cubic ease-out `requestAnimationFrame`. Falls back to immediate
 * application under JSDOM / reduced-motion so automated tests stay deterministic.
 */
export function animateJointTransition(options: {
  readonly from: Readonly<Record<string, number>>;
  readonly to: Readonly<Record<string, number>>;
  readonly durationMs?: number;
  readonly onUpdate: (joints: Record<string, number>) => void;
  readonly onComplete?: () => void;
}): () => void {
  const { from, to, durationMs = 220, onUpdate, onComplete } = options;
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
    onUpdate(interpolateJointMaps(from, to, progress));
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
