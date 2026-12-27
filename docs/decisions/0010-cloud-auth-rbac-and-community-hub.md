# ADR 0010: Cloud Control Plane (`auth.hiyelx.com` / `app.hiyelx.com`), Workspace RBAC & Open Community Hub

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

As HIYELX reaches `v2.0.0`, engineers need:
1. Persistent Workspaces and Machines that survive browser port changes or restarts (`app.hiyelx.com`), rather than ephemeral `127.0.0.1:<random-port>` `localStorage`.
2. Clean, dedicated Sign In (`/signin`) and Registration (`/register`) flows with Google OAuth, Email/Password, a unique `@username` developer handle, and HIYELX's own legal agreements.
3. Strict Workspace ownership of Machines (`Workspace → Team → Machine`, never user-owned machines) with role- and team-scoped access control when multiple engineers share a Workspace.
4. An open-source Community Hub (`/community`) and Developer Profiles (`/@<username>`) where published Machines bundle their full `README.md`, `robot.yaml`, `environment.yaml`, `routes/*.yaml`, and Python SDK code for 1-click import or fork into any Workspace.

At the same time, **ADR 0002** and repository engineering rules mandate that **HIYELX Runtime remains 100% local-first** and must never require cloud auth, internet access, or Supabase to run robots.

## Decision

1. **Strict Runtime vs. Control Plane Split:**
   - **HIYELX Runtime (`src/hiyelx/`)** stays 100% local-first and offline-capable. Zero Supabase or cloud SDK dependency enters the Python package.
   - **Optional Hosted Studio (`auth.hiyelx.com` + `app.hiyelx.com` on Vercel)** manages identities, Workspaces, Teams, Machine metadata/documents, live presence heartbeats, and the public Community Hub via a pluggable `ControlPlaneRepository` (`LocalPreviewControlPlane` by default; `SupabaseControlPlane` backed by Supabase Auth + Postgres + RLS when `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` are configured).
2. **Single Vercel Deployment with Hostname + Path Routing:**
   - `studio-app/vercel.json` serves a single build across `/signin`, `/register`, `/legal/{terms,privacy,agreement}`, `/w/:workspaceSlug`, `/community`, `/@:username`, and `/@:username/:machineSlug`.
   - When custom DNS binds `auth.hiyelx.com` and `app.hiyelx.com` to Vercel, the router automatically resolves the auth vs. app default landing surface from `window.location.hostname`.
3. **Auth & Unique Developer Handle (`@username`):**
   - Registration requires a unique lowercase handle (`^[a-z0-9][a-z0-9_-]{2,29}$`), rejecting reserved platform routes, and records acceptance of HIYELX's Terms of Use, Privacy Policy, and End User Agreement (`/legal/*`).
   - Google OAuth accounts without a handle complete a 1-step `@username` claim before entering a Workspace.
4. **Workspace-Owned Machines & Team-Scoped RBAC:**
   - Every Machine belongs strictly to `(workspace_id, team_id)`.
   - `workspace_owner` and `workspace_admin` access all Teams/Machines in the Workspace; `robotics_engineer`, `fleet_operator`, and `viewer` access only their assigned Teams (`teamIds` or `allTeamsAccess`).
   - Workspace UI consolidates machine creation into a single **`New Machine`** flow (`Official Platforms`, `Community Hub`, `Import YAML`), removing duplicate header/empty-state buttons.
5. **Immutable Versioned Community Machine Packages (`@username/slug`):**
   - Publishing a Machine creates an immutable versioned snapshot containing `README.md`, `robot.yaml`, `environment.yaml`, `routes/*.yaml`, and Python SDK code, passing through a **fail-closed secret sanitizer** that strips `api-key.json`, `.env`, private keys, and capability tokens.
   - Users can import Community Machines directly inside `New Machine` or click **Use in New Machine (Fork)** while browsing `/community` or `/@<username>/<machine-slug>`.
6. **Opt-In Local Loopback Bridge & Offline Disk Persistence (`StudioHost`):**
   - `StudioHost` keeps strict loopback-only security by default (`ADR 0002`), and adds an explicit opt-in `--allow-origin <origin>` flag (exact-origin allowlist CORS + Chrome Private Network Access `Access-Control-Allow-Private-Network: true`, never `*`, still requiring the 256-bit `X-HIYELX-Studio-Capability` header) so `https://app.hiyelx.com` can drive a local `127.0.0.1` workstation live.
   - `StudioHost` also exposes an authenticated local workspace snapshot store (`GET/PUT /api/v1/workspace-snapshot` → `~/.hiyelx/studio/workspace.json`) so offline sessions preserve machines across port restarts.

## Consequences

- **Positive:** Seamless cloud/Vercel onboarding, persistent multi-user Workspaces, real open-source robot sharing (`@username/machine`), and zero compromise on local-first robot execution safety.
- **Trade-offs:** Dual persistence (`localStorage`/disk snapshot vs. Supabase Postgres RLS) requires keeping `ControlPlaneRepository` contracts tested across both adapters.
