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

Opening a machine enters `MachineConfigurationStudio` with a unified top 3-tab switcher (**`Connection` · `Builder` · `Code`**):

1. **`Connection` (Default View):** Sim-first 4-column interactive SVG topology canvas (`HIYELX Studio` → `Simulation Runtime` / `Local Network` → `Main Part` → `Sub / Remote Parts`) with HIYELX engine pills (**HIYELX Pulse** kinematic & **HIYELX Forge** 3D contact physics), auto-assigned `sim://` hosts in Simulation mode, and hardware host/CLI controls revealed only in Real Hardware mode.
2. **`Builder`:**
   - **Streamlined Organization Tree:** Top `+ Add Component` + `Templates` actions, VS Code-style inline folder creation & confirmation-guarded deletion, native drag-and-drop components across folders, **Working Environment**, and collapsible **Automation** (`Services`, `Triggers`, `Jobs`).
   - **Interactive Component Flowchart:** Smooth draggable nodes with 16px grid snap, `Auto-Layout`, zoom (`65%–135%`), live rubber-band port-to-port linking (`Depends On` vs `Channel`), direct canvas edge delete pills, and Kahn DAG cycle checks.
   - **Universal 4-Section Component Drawer:** Deterministic top-to-bottom layout across every component type — `01 · Parameters` (grouped schema-driven inputs + `+ Add Field`), `02 · {id}.settings.json` (dark IDE JSON editor synced 2-way), `03 · Connections & Links` (inline Link Editor without jumping away), and `04 · Tree Folder` — alongside **Documentation & Examples**.
   - **Automation Inspector:** Full CRUD cards for `Services`, `Triggers`, and `Jobs` with component-aware metric suggestions, bidirectional `Trigger → Job` linking, 1-click industrial safety presets, and simulated `Test` / Pre-Flight-gated `Run` verification.
   - **Component & Template Registry (`ComponentCatalogModal`):** Filterable by `All`, `★ Favorites`, `HIYELX Official`, `Simulation`, and `Community` (`tpl-*`, `env-tpl-*`).
   - **Per-Machine Working Environment:** Templates, conveyors, workpieces, obstacles, drop zone, and `environment/environment.yaml` live-synced across Builder, Motion, and Simulate.
3. **`Code`:** Simplified 3-group file explorer (**Source · Editable**: `robot.yaml` with live unsaved dot; **Generated · Read-Only**: `hiyelx.yaml`, `hiyelx.json`, `graph.yaml`, `environment.yaml`, `machine_sdk.py`; **Review**: `diff.patch` with `+N/-M` counters) inside a unified `#0d1117` dark IDE with inline `Find`, `Revert to Saved`, `Edit Scene ↗`, fail-closed Schema Validator, and status bar.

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
