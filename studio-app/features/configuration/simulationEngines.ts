import type { PhysicsEngine } from "@hiyelx/config-engine";

export type HiyelxSimEngineId = "pulse" | "forge";

export interface ForgeKernelStatus {
  readonly available: boolean;
  readonly version: string | null;
  readonly installCommand: string | null;
}

export interface HiyelxSimEngineSpec {
  readonly id: HiyelxSimEngineId;
  readonly configValue: PhysicsEngine;
  readonly brandName: string;
  readonly shortLabel: string;
  readonly tagline: string;
  readonly description: string;
  readonly statusBadge: string;
  readonly readyNow: boolean;
}

export const HIYELX_SIM_ENGINES: readonly HiyelxSimEngineSpec[] = [
  {
    id: "pulse",
    configValue: "kinematic",
    brandName: "HIYELX Pulse",
    shortLabel: "Pulse",
    tagline: "Instant Kinematic Engine",
    description:
      "Zero external dependencies. Verifies joint angles, FK/IK, velocity & acceleration limits, and trajectories instantly.",
    statusBadge: "Zero-Dep · Active",
    readyNow: true,
  },
  {
    id: "forge",
    configValue: "mujoco",
    brandName: "HIYELX Forge",
    shortLabel: "Forge",
    tagline: "3D Contact Physics Engine",
    description:
      "Full 3D rigid-body simulation with gravity, friction, contact forces, and torque dynamics.",
    statusBadge: "3D Physics · Beta",
    readyNow: false,
  },
] as const;

export function resolveHiyelxSimEngine(engine: PhysicsEngine | undefined): HiyelxSimEngineSpec {
  if (engine === "mujoco" || engine === "pybullet") {
    return HIYELX_SIM_ENGINES[1]!;
  }
  return HIYELX_SIM_ENGINES[0]!;
}

/**
 * Deterministic HIYELX virtual addressing for Simulation mode.
 * Users never need to invent hostnames when simulating locally; switching to
 * Hardware reveals and preserves the physical controller hostname.
 */
export function formatSimulationHost(machineSlug: string, partSlug?: string): string {
  const safeMachine = machineSlug.trim() || "machine";
  if (partSlug && partSlug.trim().length > 0) {
    return `sim://${safeMachine}/${partSlug.trim()}.hiyelx.local`;
  }
  return `sim://${safeMachine}.hiyelx.local`;
}
