# HIYELX Studio & Workspace Architecture (`v2.0.0` Track)

HIYELX Studio runs from a **single TypeScript/React codebase** (`studio-app/`) in two deployment targets:

- **Local-First Mode (`VITE_HIYELX_MODE=local`, default):** Served offline by `hiyelx studio --web` on `http://127.0.0.1:<port>/app/` with zero login barrier. `resolve_web_app_bundle()` automatically resolves release-wheel bundled assets (`hiyelx/studio/web_dist/`, staged via `scripts/bundle_studio_web.py`) before local `studio-app/apps/desktop/dist/` builds, failing closed on symlinks. Inspect bundle status anytime with `hiyelx probe`.
- **Cloud Console Mode (`VITE_HIYELX_MODE=cloud`, `v3.0.0` Seed target):** Built via `pnpm --dir studio-app build:cloud` for `app.hiyelx.com` with 3-step workspace onboarding.

> Note: `src/hiyelx/studio/assets/` houses only the minimal embedded `StudioHost` fallback diagnostic shell packaged inside the Python wheel; all full RDE development happens in `studio-app/`.

---

## 1. Clean 3-Tier Hierarchy & 4-Section Workflow

```text
Workspace (Organization)
 └── Location = Team (Flat access boundary — no nested sub-locations)
      └── Machine (Starts blank or from 1 of 5 @hiyelx Verified flagship platforms)
           ├── 1. Configure (Topology · Builder + Frames + Environment · Code + URDF Preview)
           ├── 2. Connect   (StudioHost Attach · api-key.json + IDE Kit · Ping & Starter Programs)
           ├── 3. Operate   (60 FPS 3D Stage · Live / Control / Praxis Drawer · IDE Command Stream · Safe Stop)
           └── 4. Observe   (SSE Monitor · history.sqlite3 Replay · Diagnostics)
```

---

## 2. Primary Surfaces

1. **Fleet Console (`ProjectsHubView`):**
   - Displays Location/Team filters with active counts and decluttered Machine Cards showing **`HIYELX Pulse` / `HIYELX Forge`** engine badges, resource counts, and frame counts.
   - New machines start genuinely clean (zero hardcoded fallback robots).
2. **`Configure` (`Topology · Builder · Code`):**
   - **Topology:** Local `StudioHost` status and simulation engine selection (`HIYELX Pulse` / `HIYELX Forge`).
   - **Builder:** Unified **`Add Component / Registry`** modal (`@hiyelx` HAL Components + 5 Flagship Robot Platforms + 1-click `.urdf` & `.zip` import), draggable `depends_on` DAG flowchart, Component Drawer with Form + JSON **Frame Editor** (`parent`, `mm` translation, `ov_degrees`, `geometry`), `GuidedCalibrationWizard`, and geometric **Working Environment** (`boxes`, `spheres`, `zones`).
   - **Code:** Declarative file explorer (`robot.yaml`, `hiyelx.yaml`, `environment.yaml`, `diff.patch`) paired with live URDF preview.
3. **`Connect`:**
   - 3-step IDE onboarding: attach `StudioHost`, copy `uv` setup & `api-key.json` (`hiyelx connect init`), verify with `Ping` / quick test actions, and run environment-calibrated `HiyelxProgram` starter templates from VS Code, Cursor, or PyCharm.
4. **`Operate`:**
   - Full-bleed Light/Dark 60 FPS 3D WebGL2 stage with live `World → Arm → Gripper` frame axes (`WorldFrameTreeOverlay`), GPU motion trail, and a 3-tab drawer (**`Live · Control · Praxis`**):
     - **Live:** Structured **IDE Command Stream** synchronizing external Python `HiyelxProgram` / `Machine` steps, workpieces, and obstacles in real time.
     - **Control:** Manual Cartesian/Joint jog, inline two-way **Saved Poses** (`Zero` + custom poses), Teach-to-Code export, 50 Hz trajectory preview, `HIYELX Forge` physics, and `PolicyShield` gate.
     - **Praxis:** **`HIYELX Praxis (SI)`** spatial motion-to-Python planner compiling natural-language cell tasks directly into runnable `HiyelxProgram` code.
   - Always-accessible **`Safe Stop`** control.
5. **`Observe`:**
   - 15–30 Hz SSE telemetry (`Monitor`), persisted `history.sqlite3` runs (`Replay` → `Replay in Forge`), and fault analysis (`Diagnostics`).

---

## 3. Studio Monorepo Package Map (`studio-app/`)

| Path | Responsibility |
|---|---|
| `packages/api-client` | Typed `127.0.0.1` HTTP, SSE, `LiveMachineState`, Motion, Forge, Library, and PolicyShield client |
| `packages/config-engine` | Bidirectional `robot.yaml` v2/v3 parsing, `ComponentFrame` validation, and lossless round-trip patching |
| `packages/kinematics-engine` | 6-DOF SE(3) FK/IK, `frameTree.ts` (`World → Parent → Child` transforms), multi-limb groups, `cortex.ts`, 50 Hz TOPP-RA/BiRRT* |
| `packages/workspace-engine` | Workspaces, Locations, Machines, curated `@hiyelx` catalog (`catalog.ts`), v3 compiler, and `hiyelx.Machine` SDK snippet generator |
| `packages/graph-engine`, `code-editor`, `manifest-engine`, `project-engine`, `telemetry`, `workflow-engine`, `ui` | Kahn DAG validator, declarative code viewer, manifests, project snapshots, bounded telemetry buffers, workflows, and HIYELX brand UI |
| `features/` | 15 feature modules (`applications`, `auth`, `configuration`, `deploy`, `dev-env`, `diagnostics`, `fragments`, `kinematics`, `monitor`, `onboarding`, `projects`, `replay`, `shell`, `simulation`, `workspace`) |
| `tests/unit/` & `tests/component/` | 25 capability-named Vitest & React Testing Library suites (`128` tests) |
