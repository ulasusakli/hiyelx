/**
 * Hostname- and path-aware SPA router for HIYELX Studio (`auth.hiyelx.com` + `app.hiyelx.com` + Vercel).
 *
 * Works identically on:
 * - Local loopback (`http://127.0.0.1:<port>/app/`)
 * - Single Vercel preview/production deployment (`https://*.vercel.app/signin`, `/register`, `/community`, `/@user`)
 * - Split custom domains (`https://auth.hiyelx.com` + `https://app.hiyelx.com`)
 */

export type LegalDocKind = "terms" | "privacy" | "agreement";

export type StudioRouteMatch =
  | { readonly kind: "root" }
  | { readonly kind: "home" }
  | { readonly kind: "signin" }
  | { readonly kind: "register" }
  | { readonly kind: "legal"; readonly doc: LegalDocKind }
  | { readonly kind: "community" }
  | { readonly kind: "developer_profile"; readonly username: string }
  | { readonly kind: "community_machine"; readonly username: string; readonly slug: string }
  | { readonly kind: "workspace"; readonly workspaceSlug: string }
  | { readonly kind: "machine"; readonly workspaceSlug: string; readonly machineSlug: string };

/**
 * Determines whether `/` should render the public HIYELX Product Landing Page (`hiyelx.com` /
 * `hiyelx.vercel.app`) when unauthenticated rather than jumping directly to the Sign In gate.
 * Dedicated `auth.*` and `app.*` subdomains go straight to the auth gate / workspace console.
 */
export function shouldShowLandingAtRoot(
  mode: "local" | "cloud",
  hostname = "",
): boolean {
  const cleanHost = hostname.trim().toLowerCase();
  if (
    cleanHost === "auth.hiyelx.com" ||
    cleanHost.startsWith("auth.") ||
    cleanHost === "app.hiyelx.com" ||
    cleanHost.startsWith("app.")
  ) {
    return false;
  }
  return mode === "cloud";
}

export function parseStudioLocation(pathname: string, hostname = ""): StudioRouteMatch {
  const cleanHost = hostname.trim().toLowerCase();
  const normalized = pathname.replace(/\/+$/, "") || "/";
  const stripped = normalized.startsWith("/app/")
    ? normalized.slice(4) || "/"
    : normalized === "/app"
      ? "/"
      : normalized;

  if (stripped === "/home") {
    return { kind: "home" };
  }
  if (stripped === "/signin" || stripped === "/login") {
    return { kind: "signin" };
  }
  if (stripped === "/register" || stripped === "/signup") {
    return { kind: "register" };
  }
  if (stripped === "/legal/terms" || stripped === "/terms") {
    return { kind: "legal", doc: "terms" };
  }
  if (stripped === "/legal/privacy" || stripped === "/privacy") {
    return { kind: "legal", doc: "privacy" };
  }
  if (stripped === "/legal/agreement" || stripped === "/agreement") {
    return { kind: "legal", doc: "agreement" };
  }
  if (stripped === "/community" || stripped === "/explore") {
    return { kind: "community" };
  }

  const devMachineMatch = /^\/@([a-z0-9][a-z0-9_-]{1,29})\/([a-z0-9][a-z0-9_-]{0,63})$/i.exec(
    stripped,
  );
  if (devMachineMatch) {
    return {
      kind: "community_machine",
      username: devMachineMatch[1]!.toLowerCase(),
      slug: devMachineMatch[2]!.toLowerCase(),
    };
  }

  const devProfileMatch = /^\/@([a-z0-9][a-z0-9_-]{1,29})$/i.exec(stripped);
  if (devProfileMatch) {
    return {
      kind: "developer_profile",
      username: devProfileMatch[1]!.toLowerCase(),
    };
  }

  const machineMatch = /^\/w\/([a-z0-9-]+)\/m\/([a-z0-9-]+)$/i.exec(stripped);
  if (machineMatch) {
    return {
      kind: "machine",
      workspaceSlug: machineMatch[1]!.toLowerCase(),
      machineSlug: machineMatch[2]!.toLowerCase(),
    };
  }

  const workspaceMatch = /^\/w\/([a-z0-9-]+)$/i.exec(stripped);
  if (workspaceMatch) {
    return {
      kind: "workspace",
      workspaceSlug: workspaceMatch[1]!.toLowerCase(),
    };
  }

  if (cleanHost === "auth.hiyelx.com" || cleanHost.startsWith("auth.")) {
    return { kind: "signin" };
  }

  return { kind: "root" };
}

export function buildStudioPath(route: StudioRouteMatch): string {
  switch (route.kind) {
    case "home":
      return "/home";
    case "signin":
      return "/signin";
    case "register":
      return "/register";
    case "legal":
      return `/legal/${route.doc}`;
    case "community":
      return "/community";
    case "developer_profile":
      return `/@${route.username}`;
    case "community_machine":
      return `/@${route.username}/${route.slug}`;
    case "workspace":
      return `/w/${route.workspaceSlug}`;
    case "machine":
      return `/w/${route.workspaceSlug}/m/${route.machineSlug}`;
    case "root":
    default:
      return "/";
  }
}

export function syncBrowserPath(path: string, replace = false): void {
  if (typeof window === "undefined" || !window.history) return;
  // Never mutate /app/ loopback paths that expect relative static assets on StudioHost
  const current = window.location.pathname;
  if (window.location.protocol === "file:" || current.startsWith("/app")) return;
  if (current === path) return;
  try {
    if (replace) {
      window.history.replaceState(null, "", path);
    } else {
      window.history.pushState(null, "", path);
    }
  } catch {
    // Ignore history API restrictions in sandboxed environments.
  }
}
