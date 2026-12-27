# ADR 0011: Local-First Bidirectional Studio ↔ IDE Project Folder Sync

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

In HIYELX `v2.0.0`, engineers develop robotics applications in their local IDE (VS Code, Cursor, PyCharm) inside a Python project folder (e.g., `my-cell-app/`) while simultaneously authoring robot topologies (`robot.yaml`), Working Environments (`environment.yaml`), Saved Poses, and running 3D simulations in HIYELX Studio (`Configure`, `Operate`, `Connect`).

Previously, keeping Studio and the IDE folder aligned required manually downloading `robot.yaml`, `environment.yaml`, `pyproject.toml`, and starter `.py` scripts from the browser and dropping them into the project directory every time a component or environment changed. Furthermore, editing `robot.yaml` or `environment.yaml` in the IDE did not flow back into Studio's `Configure` or `Operate` views.

At the same time, **ADR 0002** and HIYELX's engineering baseline require:
1. HIYELX Runtime and StudioHost remain **100% local-first** and offline-capable.
2. No arbitrary filesystem access is ever exposed over HTTP — all file operations must remain strictly bounded inside an explicit project root with 256-bit capability authentication, symlink rejection, and schema validation.
3. Unsaved user work in the IDE must never be silently overwritten on connect.

## Decision

We introduce a bounded **Local Project Folder Sync Bridge** on `StudioHost`, rolled out in two incremental phases:

### Phase A (Implemented Now): 2-Way `robot.yaml` & `environment.yaml` Sync + Direct Starter Write

1. **Explicit Project Root Binding (`--project-dir`):**
   - `hiyelx studio --web` accepts `--project-dir <dir>` to explicitly bind a local project folder.
   - When `--write-credentials <path>` is passed without `--project-dir`, `StudioHost` binds the parent directory of the credentials file (the developer's IDE project root) automatically.
   - When neither flag is passed, project folder sync remains **disabled** (`enabled: false`), preserving ADR 0002's read-only loopback baseline.

2. **Strict Fail-Closed Security Boundary (`src/hiyelx/studio/project_sync.py`):**
   - All project endpoints require the 256-bit `X-HIYELX-Studio-Capability` header and pass `Host` + exact `Origin` checks.
   - **2-Way Live Synced Allowlist:** Strictly `"robot.yaml"` and `"environment.yaml"` at the top level of `project_dir`.
   - **On-Demand Starter Write Allowlist:** Explicitly user-triggered writes only for top-level `"pyproject.toml"` and `^[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.py$` scripts (`overwrite: false` by default unless confirmed).
   - **Hard Rejections:** Path separators, `..`, dotfiles (`.env`, `.git`), `api-key.json`, symlinks (`O_NOFOLLOW` + `lstat`), oversized files (`> 131,072` bytes), and invalid YAML schemas (`load_robot_config_from_str` / `parse_working_environment_yaml` fail closed before atomic `os.replace`).
   - API responses expose only the sanitized directory basename (`project_dir_name`), never full host OS paths.

3. **Authenticated Loopback Endpoints (`StudioHost`):**
   - `GET /api/v1/project/files` — returns `{ schema_version: "1", enabled, project_dir_name, files }` with content, `sha256`, `size_bytes`, `mtime_ns`, `valid`, and validation `error` for `robot.yaml` and `environment.yaml`.
   - `POST /api/v1/project/files` — atomically writes one allowlisted file with optional optimistic concurrency guard (`expected_sha256` → HTTP `409 conflict` on concurrent IDE edit) and returns the refreshed file snapshot.

4. **Echo-Free & Conflict-Safe Studio ↔ IDE Reconciliation (`StudioApp`):**
   - **Fresh IDE folder (file absent on disk):** Studio auto-pushes active `robot.yaml` / `environment.yaml` into the project folder so the IDE immediately has live configs with zero manual downloads.
   - **Existing differing file on connect:** Studio never silently overwrites disk; it surfaces a non-blocking **Sync Conflict** prompt (`Load IDE → Studio` vs. `Overwrite IDE ← Studio`) until reconciled.
   - **Steady-state 2-way sync:**
     - `Studio → IDE`: Valid `Configure` / `Working Environment` edits debounce-write to disk and record the returned `sha256`.
     - `IDE → Studio`: Periodic loopback polling (`GET /api/v1/project/files`) detects disk `sha256` changes; valid edits immediately reconcile Builder (`handleYamlChange`) and Operate (`parseEnvironmentYaml`), while mid-edit syntax errors fail closed without corrupting Studio state.

### Phase B (Implemented): Portable `poses.yaml`, `routes/*.yaml` & Python `scenes/*.py` Discovery and Execution

1. **2-Way `poses.yaml` Sync:**
   - Added `"poses.yaml"` (`schema_version: "1"`, `kind: hiyelx.saved_poses`) to `SYNCED_CONFIG_FILENAMES` so Operate's **Quick Locations**, local IDE Git files, and Python SDK (`cell.poses`) stay aligned bidirectionally.
   - `StudioHost` seeds `LiveMachineControlStore` from valid `poses.yaml` on startup and persists Python SDK `add_pose` / `delete_pose` mutations back to `poses.yaml`.

2. **Portable `routes/*.yaml` Discovery, Save & Execution:**
   - Extended strict path allowlisting to single-level `routes/[A-Za-z0-9][A-Za-z0-9_-]{0,47}.yaml` (non-symlink parent & file, validated with `MotionRouteSpec` schema v1).
   - Aligned Operate's `serializeSequenceToRouteYaml` with `MotionRouteSpec` (`action: move_joints`, `units: rad`, `values`, optional `gripper_aperture_m` & `wait` dwell steps) and added a 1-click **Save to `routes/`** button in Operate.

3. **AST-Only `scenes/*.py` Discovery & Capability-Gated Execution (`@hiyelx.scene`):**
   - Exported `@hiyelx.scene` decorator in `hiyelx.program` and `hiyelx.__init__`.
   - `GET /api/v1/project/files` statically parses `scenes/*.py` strictly via `ast.parse` (zero module import or code execution on scan) to discover `@scene` functions, `async def scene_*` functions, and `HiyelxProgram` subclasses.
   - Added `GET`/`POST /api/v1/project/run` (`LocalProjectRunner` + isolated `python -m hiyelx.studio.scene_runner` subprocess passing loopback URL & capability token strictly via environment variables) allowing at most one active project run at a time (HTTP `409 project_run_busy` on concurrent trigger) with clean subprocess termination and fail-closed `safe_stop()` on operator `stop`.
   - Added Operate's **Project Scenes & Routes** drawer panel (`Run` / `Stop`, bounded live console tail, `+ Scene` starter creation).

## Consequences

- **Positive:** Eliminates manual download-and-drop churn between Studio and VS Code/Cursor/PyCharm, makes the local IDE folder the true version-controllable source of truth (`git`), and guarantees `Configure`, `Operate`, and Python scripts stay coherent.
- **Trade-offs:** Requires careful optimistic concurrency (`sha256`) and schema fail-closed validation on both Python and TypeScript sides to prevent sync echo loops or mid-typing overwrites.
