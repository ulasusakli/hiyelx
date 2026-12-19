export type HostConnectionState = "offline" | "connecting" | "online" | "reconnecting";

export interface HostConnectionHealth {
  readonly status: HostConnectionState;
  readonly latencyMs: number | null;
  readonly lastCheckedAt: string | null;
  readonly hostVersion: string | null;
  readonly appVersion: string | null;
}

export const INITIAL_HOST_HEALTH: HostConnectionHealth = {
  status: "offline",
  latencyMs: null,
  lastCheckedAt: null,
  hostVersion: null,
  appVersion: null,
};

export function resolveEffectiveHostState(
  connectedOrigin: string | null,
  hostHealth?: HostConnectionHealth | null,
): HostConnectionState {
  if (hostHealth) {
    if (hostHealth.status === "connecting" || hostHealth.status === "reconnecting") {
      return hostHealth.status;
    }
    if (hostHealth.status === "online" && connectedOrigin !== null) {
      return "online";
    }
    return "offline";
  }
  return connectedOrigin !== null ? "online" : "offline";
}

export function formatHostCheckedTime(iso: string | null): string {
  if (!iso) return "Never";
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "Just now";
  }
}
