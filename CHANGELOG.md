# Changelog

All notable changes to **HIYELX** are documented here.
The repository follows semantic milestone staging toward the `v1.0` public release and `v2.0` Pre-Seed platform target.

---

## [v0.8] — 2026-11-28 (Pre-Seed Engineering Baseline)

Current foundation entering Founder Account project management (`v0.8` → `v1.0` → `v2.0`).

### Core Runtime, Kinematics & Motion
- **Deterministic Runtime & HAL:** Resource Core, vendor-neutral `Motor` API, Kahn DAG startup/rollback/reverse shutdown, loopback gRPC boundary (`proto/hiyelx/v1`), RB-1 operation deadlines, RB-2 ordered `safe_stop()`, private Unix-socket foreground runtime owner, and durable SQLite WAL `history.sqlite3` event store.
- **Configuration v2 & Multi-Part v3:** Fail-closed `robot.yaml` (`schema_version: "2"`) and Multi-Part `hiyelx.yaml` (`schema_version: "3"`) with Main/Sub/Remote Parts, Fragments, Services, Triggers, Jobs, Maintenance Windows, and zero-touch `hiyelx-defaults.json` provisioning (`hiyelx deploy`).
- **6-Stage Hybrid Motion Pipeline (`hiyelx.motion`):** World-rooted `FrameTree`, stateless `WorldState` (OBBs + attached payloads), multi-seed SE(3) DLS IK (`HIYELXSolver`), terminal URDF `flange_to_tool0` support, `BiRRT-Connect`, `CHOMP` obstacle-clearance smoothing, two-pass **TOPP-RA** 50 Hz time parameterization, SHA-256 `MotionPlanSnapshot`, `RuntimeMotionExecutor`, and 2D Hybrid A* `plan_on_map`.
- **Simulation & Fault Testing:** Built-in 50 Hz kinematic simulation backend, 6 simulation presets (`SimServo`, `SimBLDC`, `SimGripper`, `SimIMU`, `SimEncoder`, `SimRangeSensor`), optional `MuJoCo` / `PyBullet` adapters, and deterministic Fault Injection → `safe_stop()`.
- **External Driver SDK:** `hiyelx scaffold motor-driver`, explicit `ModelRegistry` registration, software-only compliance harness, and DYNAMIXEL XL430-W250-T opt-in reference driver (software readiness complete; physical bench acceptance tracked separately).

### HIYELX Studio & 3D Simulation
- **Clean 3-Tier Fleet Hierarchy:** `Workspace (Organization) → Flat Location (Team) → Bespoke Machine` with dual Local-First (`127.0.0.1`) and Web/Cloud (`auth.hiyelx.com` / `app.hiyelx.com`) build modes from one codebase.
- **Unified 3-Mode Machine Configuration Studio (`Connection · Builder · Code`):**
  - **Connection:** Sim-first 4-column interactive SVG topology canvas (`HIYELX Pulse` / `HIYELX Forge` engines, automatic `sim://` hosts, contextual Hardware mode controls).
  - **Builder:** Smooth draggable flowchart with 16px grid snap, zoom, direct canvas edge deletion, simplified `Depends On` / `Channel` linking, VS Code-style folder tree with safe delete confirmation & drag-and-drop, universal 4-section component inspector (`01 · Parameters` → `02 · JSON` → `03 · Connections & Links` → `04 · Tree Folder`), and full `Automation` CRUD (`Services`, `Triggers`, `Jobs` with presets, bidirectional links & test/dry-run).
  - **Code:** Simplified 3-group explorer (`Source`, `Generated`, `Review`) in a unified `#0d1117` dark IDE with inline `Find`, live unsaved/`+N/-M` diff indicators, `Revert to Saved`, `Edit Scene ↗`, and status bar.
- **Industrial CAD WebGL2 3D Stage:** Native Z-up URDF SE(3) parent-child kinematic tree, offline `RoomEnvironment` PBR studio reflections, `RoundedBoxGeometry` industrial links, rotating harmonic-drive angle-index ticks, SE(3)-attached ISO-9409 parallel gripper, toggleable RGB `TF` coordinate frames, velocity-graded trajectory ribbon, and 5 Sample Motion Routes.
- **Observability & Replay:** `127.0.0.1` capability-token `StudioHost`, 15–30 Hz SSE live telemetry stream, Diagnostics, and read-only `history.sqlite3` Replay Timeline.

### Documentation & Governance Reset
- Consolidated 45 historical alpha/evidence files into a minimal, authoritative `v1.0` documentation set, 4 canonical ADRs (`0001`–`0004`), Founder `PROJECT_PLAN.md` & `ROADMAP.md` (`v0.8` → `v2.0`), and GitHub CI/Issue/PR governance templates.
