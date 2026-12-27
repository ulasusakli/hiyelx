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

export type StudioHostInstallSource = "github" | "local" | "pypi";
export type StudioHostLaunchMode = "installed" | "zero_install";

const DEFAULT_GITHUB_REPO_URL = "git+https://github.com/ulasusakli/hiyelx.git";

/**
 * Returns the active browser origin when HIYELX Studio is served from a hosted cloud URL
 * (e.g. `https://hiyelx.vercel.app` or `https://app.hiyelx.com`), or `null` for loopback/local.
 */
export function detectHostedStudioOrigin(explicitOrigin?: string | null): string | null {
  const raw =
    explicitOrigin !== undefined
      ? explicitOrigin
      : typeof window !== "undefined"
        ? window.location?.origin
        : null;
  if (!raw || raw === "null") return null;
  try {
    const parsed = new URL(raw);
    const isLoopback =
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1" ||
      parsed.hostname === "[::1]";
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !isLoopback) {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Idempotent 1-line command to install `hiyelx` into any fresh or existing Python project folder.
 */
export function buildProjectInstallCommand(
  installSource: StudioHostInstallSource = "github",
  localPath = "/path/to/hiyelx",
): string {
  const cleanLocal = localPath.trim() || "/path/to/hiyelx";
  if (installSource === "local") {
    return `(test -f pyproject.toml || uv init --no-readme) && uv add --editable ${cleanLocal}`;
  }
  if (installSource === "pypi") {
    return `(test -f pyproject.toml || uv init --no-readme) && uv add hiyelx`;
  }
  return `(test -f pyproject.toml || uv init --no-readme) && uv add "hiyelx @ ${DEFAULT_GITHUB_REPO_URL}"`;
}

/**
 * Builds the exact `hiyelx studio --web` launch CLI for the current browser origin, automatically
 * appending `--allow-origin <origin>` when opened from a hosted cloud deployment (Vercel / app.hiyelx.com).
 */
export function buildStudioHostCliCommand(options?: {
  readonly port?: number;
  readonly credentialsPath?: string;
  readonly hostedOrigin?: string | null;
  readonly launchMode?: StudioHostLaunchMode;
  readonly installSource?: StudioHostInstallSource;
  readonly localPath?: string;
}): string {
  const port = options?.port ?? 8765;
  const creds = options?.credentialsPath ?? "api-key.json";
  const allowOrigin = detectHostedStudioOrigin(options?.hostedOrigin);
  const originFlag = allowOrigin ? ` --allow-origin ${allowOrigin}` : "";
  const launchMode = options?.launchMode ?? "installed";

  if (launchMode === "zero_install") {
    const src = options?.installSource ?? "github";
    if (src === "local") {
      const cleanLocal = (options?.localPath ?? "/path/to/hiyelx").trim() || "/path/to/hiyelx";
      return `uv run --from ${cleanLocal} hiyelx studio --web --port ${port}${originFlag} --write-credentials ${creds}`;
    }
    if (src === "pypi") {
      return `uv run --from hiyelx hiyelx studio --web --port ${port}${originFlag} --write-credentials ${creds}`;
    }
    return `uv run --from "${DEFAULT_GITHUB_REPO_URL}" hiyelx studio --web --port ${port}${originFlag} --write-credentials ${creds}`;
  }

  return `uv run hiyelx studio --web --port ${port}${originFlag} --write-credentials ${creds}`;
}
