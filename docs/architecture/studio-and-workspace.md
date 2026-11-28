# HIYELX Studio & Workspace Architecture

HIYELX Studio runs from a **single TypeScript/React codebase** (`studio-app/`) in two deployment modes without duplicating logic:

- **Local-First Mode (`VITE_HIYELX_MODE=local`, default):** Launched via `uv run hiyelx studio --web` on `http://127.0.0.1:<port>/app/`. Opens directly into `HIYELX Local Workspace` with zero login barrier.
- **Web / Cloud Console Mode (`VITE_HIYELX_MODE=cloud`):** Hosted at `app.hiyelx.com`, authenticating via `auth.hiyelx.com` (Google OIDC + Email) and running 3-step onboarding (`Workspace → Location (Team) → Machine`).

---

## 1. Clean 3-Tier Hierarchy

```text
Workspace (Organization)
 └── Location = Team (Flat access boundary — no nested sub-locations)
      └── Machine (Bespoke 3-field create — no nested machine-internal "Project" layer)
           ├── Configure (Connection · Robot Builder · Code)
           ├── Working Environment (environment/environment.yaml)
           ├── Motion (50 Hz TOPP-RA · 5 Sample Routes · 3D CAD Stage)
           ├── Simulate (Physics Twin · Fault Injection -> safe_stop())
           └── Observe (15–30 Hz SSE Monitor · Diagnostics · history.sqlite3 Replay)
```

- **Workspace (Organization):** General Settings, **Locations (Teams)** CRUD, Billing & Plan, Members (`1/1` Local Owner in Pre-Seed; multi-user team RBAC unlocks in `v2.0`), and My Workspaces (create/switch). In Local Mode (`127.0.0.1`), every user starts with an editable local account (`Local Engineer`) persisted on their device; in Cloud Mode (`app.hiyelx.com`), identity comes from `auth.hiyelx.com`.
- **Flat Locations = Teams:** Managed cleanly inside **Workspace Settings → Locations (Teams)** (Create, Rename/Describe, Delete with safe machine reassignment). The Fleet sidebar stays uncluttered and displays each Location's live active/total machine counts alongside the pinned `Local-First Runtime Active` indicator.
- **Bespoke Machines:** Created with 3 fields (`Workspace`, `Location`, `Machine Name`). Fleet cards open the machine directly on click and support All / Active / Standby status filtering. Templates are applied inside Configure — never forced as a rigid creation wall.

---

## 2. Three-Mode Machine Configuration Studio

Opening a machine enters `MachineConfigurationStudio` with a compact **Right-Side Vertical Icon Rail**:

1. **`Connection` (Default View):** Interactive local-first connection flowchart (`HIYELX Studio 127.0.0.1` → `Direct Local Link` → `Main Part` → `Sub/Remote Parts`, alongside inactive post-seed Cloud node) + inspector for backend (`sim`/`hardware`), physics engine, tick rate, and offline CLI bootstrap.
2. **`Robot Builder`:**
   - **Machine-Rooted Organization Tree:** Components & Custom Folders, **Working Environment**, Blocks (`Services`, `Triggers`, `Jobs`, `Assisted Setup`, `Code`), and Advanced (`Maintenance Window`, `Sub-Parts`, `Remote Parts`).
   - **Interactive Component Flowchart:** Port-to-port linking (`depends_on`, `data`, `command`, `feedback`), live Kahn DAG check, Undo/Redo, Show/Hide Links, and 1-click transition to Motion / Simulate.
   - **Right-Docked Component Drawer:** Spacious dark-IDE JSON Config editor, `depends_on` pills, Delete action, and **Publisher Documentation / README + 1-click Examples**.
   - **Component & Template Registry (`ComponentCatalogModal`):** Filterable by `All`, `★ Favorites`, `HIYELX Official`, `Simulation`, and `Community` (`tpl-*`, `env-tpl-*`).
   - **Per-Machine Working Environment (3 Modes):** `Add Component` (templates, conveyors, workpieces, obstacles, drop zone), `Assisted Setup` (1-click industrial workcell recipes), and `Write Code` (`environment/environment.yaml`), live-synced across Builder, Motion, and Simulate.
3. **`Code`:** Per-machine file tree (`hiyelx.yaml`, `hiyelx.json`, `robot/robot.yaml`, `robot/graph.yaml`, `environment/environment.yaml`, `sdk/machine_sdk.py`, `.hiyelx/diff.patch`). Saving `robot/robot.yaml` validates fail-closed (v2 & v3) and immediately updates Motion and 3D Simulation.

---

## 3. Studio Package Map (`studio-app/`)

| Package / Directory | Responsibility |
|---|---|
| `packages/config-engine` | Bidirectional YAML v2/v3 parsing, validation, and comment-preserving serialization |
| `packages/graph-engine` | General robot graph (closed feedback loops) + strict DAG validation for `depends_on` |
| `packages/kinematics-engine` | Pure-TS SE(3) FK/IK, `tool0` frames, 50 Hz S-Curve/TOPP-RA planner, BiRRT*, 5 Sample Routes, Control Theory, Robotics-AI episode export |
| `packages/workspace-engine` | Workspaces, Flat Locations (Teams), Machines, Templates & Favorites, Working Environment YAML, v3 compiler, Python SDK & `hiyelx-defaults.json` generators |
| `packages/api-client` | Typed `127.0.0.1` HTTP + SSE client with in-memory capability token closure |
| `features/` | `auth`, `onboarding`, `workspace`, `projects`, `configuration`, `kinematics`, `simulation` (`WebGLRobotStage`), `monitor`, `diagnostics`, `replay`, `fragments`, `deploy` |
