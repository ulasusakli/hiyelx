# HIYELX Studio & Workspace Architecture (`v1.2.5`)

HIYELX Studio runs from a **single TypeScript/React codebase** (`studio-app/`) in two deployment targets:

- **Local-First Mode (`VITE_HIYELX_MODE=local`, default):** Served offline by `uv run hiyelx studio --web` on `http://127.0.0.1:<port>/app/` with zero login barrier.
- **Cloud Console Mode (`VITE_HIYELX_MODE=cloud`):** Built via `pnpm --dir studio-app build:cloud` for `app.hiyelx.com` with 3-step workspace onboarding.

> Note: `src/hiyelx/studio/assets/` houses only the minimal embedded `StudioHost` fallback diagnostic shell packaged inside the Python wheel; all full RDE development happens in `studio-app/`.

---

## 1. Clean 3-Tier Hierarchy & 4-Step Pre-Seed Workflow

```text
Workspace (Organization)
 └── Location = Team (Flat access boundary — no nested sub-locations)
      └── Machine (Starts blank or from 1 of 5 @hiyelx Verified Greek Sculpture platforms)
           ├── 1. Configure (Connection + PythonConnectPanel · Builder + Frames · Code)
           ├── 2. Motion    (Single-Machine 3D Scene · Frame Tree · Target Frame IK · HIYELX Cortex)
           ├── 3. Simulate  (Workspace Cell · HIYELX Pulse 50 Hz / Forge 500 Hz · CI & PolicyShield)
           └── 4. Observe & Connect (1-Click Python SDK Header Jump · SSE Monitor · Replay -> Forge)
```

---

## 2. Primary Surfaces

1. **Fleet Console (`ProjectsHubView`):**
   - Displays the 4-step Pre-Seed workflow strip (`Configure → Motion → Simulate → Connect`), Location/Team filters with active counts, and decluttered Machine Cards showing **`HIYELX Pulse` / `HIYELX Forge`** engine badges, resource counts, and frame counts.
   - New machines start genuinely clean (zero hardcoded fallback robots).
2. **`Configure` (`Connection · Builder · Code`):**
   - **Connection:** Interactive topology canvas (`HIYELX Pulse` / `HIYELX Forge` selector) + **`Connect Python to Your Machine` (`PythonConnectPanel`)** providing 1-click `api-key.json` (`Machine Default`), machine address, live loopback ping, and a ready-to-run `from hiyelx import Machine` CLI script for VS Code, Cursor, or terminal.
   - **Builder:** Unified **`Add Component / Registry`** modal (`@hiyelx` HAL Components + Robot Platforms / 1-click `.urdf` & `.zip` import), draggable `depends_on` DAG flowchart, Component Drawer with Form + JSON **Frame Editor** (`parent`, `mm` translation, `ov_degrees`, `geometry`), `GuidedCalibrationWizard`, and geometric **Working Environment** (`boxes`, `spheres`, `zones`).
   - **Code:** Declarative file explorer (`robot.yaml` editable source, generated `hiyelx.yaml` v3 / `hiyelx.json` / `graph.yaml` / `environment.yaml` / read-only `machine_sdk.py`, and `diff.patch` review) — intentionally free of embedded Python IDE/terminal bloat.
3. **`Motion` (Machine-Scoped 3D Scene):**
   - Dedicated single-machine 3D WebGL2 viewport with live `World → Arm → Gripper` frame axes (`WorldFrameTreeOverlay`), **`Target motion frame`** selector (e.g. `gripper-1 (z:+196 mm)`), live `TCP [<frame>]` HUD, contextual bimanual group selector, **`HIYELX Cortex`** task planner, and live external `hiyelx.Machine` pose synchronization.
4. **`Simulate` (`Run · Physics · Faults`) & `Observe`:**
   - Workspace workcell simulation stage merging static `frame.geometry` volumes with environment obstacles across `HIYELX Pulse` and 500 Hz `HIYELX Forge`, 5-seed DR CI, LeRobot `v2.1` export, Fault Injection → `safe_stop()`, `PolicyShield Gate`, and `history.sqlite3` Replay → `Replay in Forge`.
   - A persistent **`Python SDK` (`SDK Live`)** shortcut in the machine header jumps to `Configure → Connection` in 1 click from any tab.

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
| `tests/unit/` & `tests/component/` | 23 capability-named Vitest & React Testing Library suites (`111` tests) |
