# HIYELX Studio & Workspace Architecture

HIYELX Studio runs from a **single TypeScript/React codebase** (`studio-app/`) in two deployment modes without duplicating logic:

- **Local-First Mode (`VITE_HIYELX_MODE=local`, default):** Launched via `uv run hiyelx studio --web` on `http://127.0.0.1:<port>/app/` with zero login barrier.
- **Web / Cloud Console Mode (`VITE_HIYELX_MODE=cloud`):** Hosted at `app.hiyelx.com`, authenticating via `auth.hiyelx.com` and running 3-step onboarding (`Workspace → Location (Team) → Machine`).

---

## 1. Clean 3-Tier Hierarchy

```text
Workspace (Organization)
 └── Location = Team (Flat access boundary — no nested sub-locations)
      └── Machine (Bespoke 3-field create)
           ├── Configure (Connection · Builder · Code + Working Environment)
           ├── Motion (3-Pane 6-DOF CAD Studio · Ghost Target · Python RPC)
           ├── Simulate (Run · Physics [HIYELX Forge] · Faults + PolicyShield Gate)
           └── Observe (15–30 Hz SSE Monitor · Diagnostics · history.sqlite3 Replay -> Forge)
```

---

## 2. Primary Workspace Surfaces

1. **`Configure` (`Connection · Builder · Code`):**
   - **Connection:** Sim-first 4-column interactive SVG topology canvas (`HIYELX Pulse` / `HIYELX Forge` pills, automatic `sim://` hosts, hardware CLI controls shown only in Real Hardware mode).
   - **Builder:** Draggable DAG flowchart (`Depends On` / `Channel`), VS Code-style folder tree, universal 4-section component drawer (`Parameters → JSON → Connections → Tree Folder`), **Working Environment** (single source of truth for conveyors, workpieces, obstacles, and drop zone), Templates & `★` Favorites, and `Automation` CRUD (`Services`, `Triggers`, `Jobs`).
   - **Code:** Unified `#0d1117` dark IDE with 3-group file explorer (`Source`, `Generated`, `Review`), inline `Find`, live `+N/-M` diff, `Revert to Saved`, and fail-closed Schema Validator.
2. **`Motion` (3-Pane CAD Motion Studio):**
   - Left **Program Sidebar** (Sample Routes, waypoint sequence, `+ Via`, actions), center **WebGL2 3D CAD Stage** (native Z-up URDF tree, 3D Ghost target, SE(3) gizmo, Risk/Speed trajectory colors), right **Context Inspector** (`Plan`, `Solver`, `Inspect & SDK`) backed by `POST /api/v1/motion/plan`.
3. **`Simulate` (`Run · Physics · Faults`):**
   - **`Run`:** Real-to-Sim Incident Reproduction card, `MotionPlanSnapshot` Dynamic Verification scorecard, 5-seed **Sim-to-Real CI & Data** (`Run DR Suite`, `Synthetic Data`, **`LeRobot v2.1`** & JSON export), and quick cell actions (`Drop Test Box`, `Reset Scene`, `Edit Cell in Builder ↗`).
   - **`Physics` (`ForgePhysicsPanel`):** Engine selector (`HIYELX Pulse` / `HIYELX Forge`), gravity/sub-step/friction tuning, closed-loop control law (`Computed Torque`, `PID + G(q)`, `Impedance`), joint torque bars, 6-axis Wrist F/T HUD, and contact vector overlay toggle.
   - **`Faults`:** Read-Only Lock, deterministic Fault Injection (`torque_saturation`, `latency`, `packet_loss`, `sensor_disconnect`) → `safe_stop()` + Physical Brake Report, and live **`PolicyShield Gate`** audit panel (`POST /api/v1/policy/shield`).
4. **`Observe`:**
   - Live SSE **Monitor**, **Diagnostics**, and read-only `history.sqlite3` **Replay** player with **`Jump to Fault`**, **`Inspect in Diagnostics`**, and **`Replay in Forge`**.

---

## 3. Studio Package Map (`studio-app/`)

| Directory | Responsibility |
|---|---|
| `packages/api-client` | Typed `127.0.0.1` HTTP, SSE, Forge, Motion, and PolicyShield client with Zod schemas and in-memory capability closure |
| `packages/config-engine` | Bidirectional YAML v2/v3 parsing, validation, and comment-preserving serialization |
| `packages/graph-engine` | Robot graph + strict Kahn DAG validation for `depends_on` |
| `packages/kinematics-engine` | Pure-TS 6-DOF SE(3) FK/IK, `tool0` frames, 50 Hz TOPP-RA/S-Curve planner, BiRRT*, Sample Routes |
| `packages/workspace-engine` | Workspaces, Locations, Machines, Templates & Favorites, Working Environment YAML, v3 compiler & SDK generators |
| `packages/code-editor`, `manifest-engine`, `project-engine`, `telemetry`, `workflow-engine`, `ui` | Shared IDE editor, manifests, projects, bounded telemetry ring buffers, automation workflows, and HIYELX brand UI primitives |
| `features/` | 15 active feature modules: `applications`, `auth`, `configuration`, `deploy`, `dev-env`, `diagnostics`, `fragments`, `kinematics`, `monitor`, `onboarding`, `projects`, `replay`, `shell`, `simulation`, `workspace` |
