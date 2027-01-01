import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Bookmark,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  Folder,
  FolderCode,
  FolderOpen,
  GitCompare,
  Link2,
  Moon,
  Network,
  PanelRightClose,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sun,
  Terminal,
  Trash2,
  Waypoints,
  Wrench,
  X,
} from "lucide-react";
import type { LibraryDesignDetail } from "@hiyelx/api-client";
import {
  HighlightedCodeView,
  YamlCodeEditor,
  type CodeEditorLanguage,
} from "@hiyelx/code-editor";
import { computeLineDiff, type ConfigValidationDiagnostic } from "@hiyelx/config-engine";
import { STUDIO_DOCS_URL, studioButtonClass, studioCardClass, StudioTabBar } from "@hiyelx/ui";
import type { ProjectFolderSyncState } from "../shell/projectFolderSync.ts";
import {
  getSceneZones,
  parseEnvironmentYaml,
  syncPrimaryDropZone,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import { WebGLRobotStage } from "../simulation/WebGLRobotStage.tsx";
import { DiffPanel } from "./DiffPanel.tsx";
import { EnvironmentTemplatePreview } from "./EnvironmentTemplatePreview.tsx";
import {
  normalizeWorkspaceFilePath,
  validateRouteYamlContent,
  type WorkspaceCustomFileKind,
  type WorkspaceCustomFileMap,
} from "./projectWorkspaceFiles.ts";
import { buildRobotPreviewFromYaml } from "./urdfPreview.ts";

export type CodeFileId =
  | "robot_v2"
  | "environment_yaml"
  | "poses_yaml"
  | "machine_v3_yaml"
  | "machine_v3_json"
  | "graph_yaml"
  | "python_sdk"
  | "diff";

type RightPaneMode = "preview" | "guide" | "off";
type GuideTopic = "robot_yaml" | "urdf" | "environment" | "python";

interface CodeFileDescriptor {
  readonly id: CodeFileId;
  readonly filename: string;
  readonly relativePath: string;
  readonly tag: string;
  readonly language: "YAML" | "JSON" | "Python" | "Diff";
  readonly editorLanguage: CodeEditorLanguage;
  readonly editable: boolean;
  readonly description: string;
}

const CODE_FILE_DESCRIPTORS: Record<CodeFileId, CodeFileDescriptor> = {
  robot_v2: {
    id: "robot_v2",
    filename: "robot.yaml",
    relativePath: "robot.yaml",
    tag: "source",
    language: "YAML",
    editorLanguage: "yaml",
    editable: true,
    description:
      "Primary robot source (design_ref, HAL components, runtime) synced 2-way with Builder, Operate & IDE. Press ⌘S / Ctrl+S to save.",
  },
  environment_yaml: {
    id: "environment_yaml",
    filename: "environment.yaml",
    relativePath: "environment.yaml",
    tag: "scene",
    language: "YAML",
    editorLanguage: "yaml",
    editable: true,
    description:
      "Working environment (zones, conveyors, workpieces, obstacles) synced 2-way with Operate & IDE. Press ⌘S / Ctrl+S to apply.",
  },
  poses_yaml: {
    id: "poses_yaml",
    filename: "poses.yaml",
    relativePath: "poses.yaml",
    tag: "poses",
    language: "YAML",
    editorLanguage: "yaml",
    editable: true,
    description:
      "Portable Saved Poses (Quick Locations) synced 2-way between Operate, IDE Git, and cell.poses. Press ⌘S / Ctrl+S to apply.",
  },
  machine_v3_yaml: {
    id: "machine_v3_yaml",
    filename: "hiyelx.yaml",
    relativePath: "hiyelx.yaml",
    tag: "v3 · auto",
    language: "YAML",
    editorLanguage: "yaml",
    editable: false,
    description:
      "Auto-compiled v3 multi-part fleet manifest generated from robot.yaml (never conflicts with routes/*.yaml). Edit robot.yaml as your source of truth.",
  },
  machine_v3_json: {
    id: "machine_v3_json",
    filename: "hiyelx.json",
    relativePath: "hiyelx.json",
    tag: "json",
    language: "JSON",
    editorLanguage: "json",
    editable: false,
    description: "Exact JSON representation of hiyelx.yaml v3 for CI pipelines and APIs.",
  },
  graph_yaml: {
    id: "graph_yaml",
    filename: "graph.yaml",
    relativePath: "graph.yaml",
    tag: "dag",
    language: "YAML",
    editorLanguage: "yaml",
    editable: false,
    description: "Auto-generated Builder topology nodes, depends_on edges, and data channels.",
  },
  python_sdk: {
    id: "python_sdk",
    filename: "machine_sdk.py",
    relativePath: "machine_sdk.py",
    tag: "py",
    language: "Python",
    editorLanguage: "python",
    editable: false,
    description:
      "Unified HiyelxProgram / RobotCell starter script (reads api-key.json automatically) ready for VS Code, Cursor, or PyCharm.",
  },
  diff: {
    id: "diff",
    filename: "diff.patch",
    relativePath: ".hiyelx/diff.patch",
    tag: "diff",
    language: "Diff",
    editorLanguage: "plain",
    editable: false,
    description: "Line-by-line audit comparing last saved disk state against current working edits.",
  },
};

interface GuideLessonCard {
  readonly id: string;
  readonly title: string;
  readonly effect: string;
  readonly code: string;
  readonly language: CodeEditorLanguage;
}

const CODE_GUIDE_LESSONS: Readonly<Record<GuideTopic, readonly GuideLessonCard[]>> = {
  robot_yaml: [
    {
      id: "ry-header",
      title: "1. Robot Identity & design_ref",
      effect:
        "Binds this machine to a curated HIYELX platform or your own workspace URDF package. Changing design_ref updates the 3D robot body immediately.",
      language: "yaml",
      code: `schema_version: "2"\nbackend: sim\nrobot:\n  id: cell-01\n  name: Assembly Arm\n  design_ref: community/hiyelx/discobolus-a6@1.0.0`,
    },
    {
      id: "ry-component",
      title: "2. Bind a HAL Actuator to a Joint",
      effect:
        "Maps a logical runtime component ID (used in Python SDK calls) onto a URDF joint with explicit software angle and torque limits.",
      language: "yaml",
      code: `- id: joint_1\n  category: actuator\n  model: sim.servo\n  bind_to:\n    joint: joint_1\n  settings:\n    min_angle_deg: -170\n    max_angle_deg: 170\n    max_torque_nm: 24.0`,
    },
    {
      id: "ry-sensor",
      title: "3. Attach a Sensor with SE(3) Frame",
      effect:
        "Mounts a camera, LiDAR, or IMU on a named URDF mount frame. Its position renders live inside Operate's World Frame Tree.",
      language: "yaml",
      code: `- id: wrist_cam\n  category: vision\n  model: sim.camera\n  bind_to:\n    mount: wrist_camera_mount\n  settings:\n    fps: 30`,
    },
  ],
  urdf: [
    {
      id: "urdf-link",
      title: "1. Physical Link & Visual Geometry",
      effect:
        "URDF defines the robot's physical 3D body in meters (Z-up). Primitives (<box>, <cylinder>, <sphere>) render instantly in HIYELX Registry → Custom Robot.",
      language: "xml",
      code: `<link name="upper_arm">\n  <visual>\n    <origin xyz="0 0 0.14" rpy="0 0 0"/>\n    <geometry><box size="0.06 0.06 0.28"/></geometry>\n    <material name="ceramic">\n      <color rgba="0.88 0.91 0.95 1"/>\n    </material>\n  </visual>\n</link>`,
    },
    {
      id: "urdf-joint",
      title: "2. Actuated Joint & Limits",
      effect:
        "Connects parent → child links. Use revolute (arms), continuous (wheels), prismatic (linear slides), or fixed (sensor mounts like tool0).",
      language: "xml",
      code: `<joint name="shoulder_pitch" type="revolute">\n  <parent link="turret_link"/>\n  <child link="upper_arm"/>\n  <origin xyz="0 0 0.11" rpy="0 0 0"/>\n  <axis xyz="0 1 0"/>\n  <limit lower="-1.65" upper="1.65" effort="20" velocity="2.8"/>\n</joint>`,
    },
    {
      id: "urdf-mesh",
      title: "3. Custom CAD Meshes (.stl / .glb)",
      effect:
        "Reference exported STL/GLB meshes inside your URDF and upload the folder as a .zip inside Add Registry → Custom Robot → URDF.",
      language: "xml",
      code: `<geometry>\n  <mesh filename="meshes/forearm.glb" scale="1 1 1"/>\n</geometry>`,
    },
  ],
  environment: [
    {
      id: "env-zone",
      title: "1. Semantic Pick / Place Zone",
      effect:
        "Draws a named workcell region in Z-up meters. Your Python scripts and Operate stage reference the exact same coordinates.",
      language: "yaml",
      code: `- id: pick_tray\n  name: Pick Tray\n  kind: pick\n  shape: box\n  position_m: [0.34, 0.16, 0.0]\n  size_xyz_m: [0.18, 0.18, 0.02]\n  yaw_deg: 0\n  color: "#2563eb"\n  color_name: blue`,
    },
    {
      id: "env-part",
      title: "2. Workpiece (Graspable Object)",
      effect:
        "Spawns a block, cylinder, or sphere into the 3D scene that the robot's gripper or Python SDK can interact with.",
      language: "yaml",
      code: `- id: block_a\n  label: Blue Cube\n  shape: box\n  position_m: [0.34, 0.16, 0.03]\n  size_m: 0.045\n  color: "#2563eb"`,
    },
    {
      id: "env-obstacle",
      title: "3. Collision Obstacle",
      effect:
        "Places a static fixture (pillar, wall, jig) checked by HIYELX motion planning and rendered in the 3D stage.",
      language: "yaml",
      code: `- id: fixture_wall\n  label: Safety Guard\n  shape: box\n  x: 0.16\n  y: -0.26\n  z: 0.12\n  size_m: 0.08\n  color: "#e11d48"`,
    },
  ],
  python: [
    {
      id: "py-connect",
      title: "1. Standard HiyelxProgram (Live & Offline)",
      effect:
        "Every component ID and Saved Pose becomes accessible via api-key.json over local StudioHost (127.0.0.1). Run in VS Code or terminal and watch Operate & Observe update live.",
      language: "python",
      code: `from hiyelx import HiyelxProgram, MotionSpeed, RobotCell\n\nclass HelloRobotProgram(HiyelxProgram):\n    name = "hello-robot"\n    default_speed = MotionSpeed.NOMINAL\n\n    async def run(self, cell: RobotCell) -> None:\n        state = await cell.state()\n        print(state.machine_name, [r.id for r in state.resources])\n        await cell.go_to_pose("Zero")\n\nif __name__ == "__main__":\n    HelloRobotProgram.execute()`,
    },
    {
      id: "py-move",
      title: "2. Command Motion & Read Verified Joint State",
      effect:
        "Streams collision-checked 50 Hz trajectories through the HAL boundary — identical code runs against local simulation and future edge hardware.",
      language: "python",
      code: `from hiyelx import JointPose, MotionSpeed, Pose3D\n\nawait cell.move_to(Pose3D(x=0.32, y=0.0, z=0.34), speed=MotionSpeed.NOMINAL)\nawait cell.move_joints(JointPose.degrees(0, -25, 48, 0, 28, 0))\nprint("Joints (deg):", await cell.arm.joint_positions())`,
    },
  ],
};

function fileIcon(id: CodeFileId) {
  switch (id) {
    case "robot_v2":
    case "machine_v3_yaml":
      return FileCode2;
    case "poses_yaml":
      return Bookmark;
    case "machine_v3_json":
      return Code2;
    case "graph_yaml":
      return Network;
    case "environment_yaml":
      return Box;
    case "python_sdk":
      return Terminal;
    case "diff":
      return GitCompare;
  }
}

export interface CodeSidebarProps {
  readonly machineSlug: string;
  readonly activeFile: CodeFileId;
  readonly onSelectFile: (id: CodeFileId) => void;
  readonly activeIdeFilePath?: string | null;
  readonly onSelectIdeFile?: (relPath: string | null) => void;
  readonly projectSync?: ProjectFolderSyncState | null;
  readonly workspaceFiles?: WorkspaceCustomFileMap;
  readonly onCreateWorkspaceFile?: (
    kind: WorkspaceCustomFileKind,
    rawName: string,
  ) =>
    | Promise<{ readonly ok: boolean; readonly path?: string; readonly error?: string }>
    | { readonly ok: boolean; readonly path?: string; readonly error?: string };
  readonly onDeleteWorkspaceFile?: (relPath: string) => void;
  readonly onSyncAllToIde?: () => Promise<{
    readonly ok: boolean;
    readonly syncedCount: number;
    readonly message: string;
  }>;
  readonly onExportProjectBundle?: () => void;
  readonly onOpenConnect?: () => void;
  readonly envDirty?: boolean;
  readonly posesDirty?: boolean;
  readonly activeCustomFileDirty?: boolean;
  readonly savedRobotYaml: string;
  readonly workingRobotYaml: string;
  readonly schemaValid: boolean;
  readonly dagValid: boolean;
  readonly diagnostics: readonly ConfigValidationDiagnostic[];
  readonly environmentEditable?: boolean;
}

export function CodeSidebar({
  machineSlug,
  activeFile,
  onSelectFile,
  activeIdeFilePath = null,
  onSelectIdeFile,
  projectSync = null,
  workspaceFiles = {},
  onCreateWorkspaceFile,
  onDeleteWorkspaceFile,
  onSyncAllToIde,
  onExportProjectBundle,
  onOpenConnect,
  envDirty = false,
  posesDirty = false,
  activeCustomFileDirty = false,
  savedRobotYaml,
  workingRobotYaml,
  schemaValid,
  dagValid,
  diagnostics,
  environmentEditable = true,
}: CodeSidebarProps) {
  const [expandedFolders, setExpandedFolders] = useState<{
    readonly config: boolean;
    readonly routes: boolean;
    readonly scenes: boolean;
    readonly generated: boolean;
  }>({
    config: true,
    routes: true,
    scenes: true,
    generated: true,
  });
  const [creatingKind, setCreatingKind] = useState<WorkspaceCustomFileKind | null>(null);
  const [newFileInput, setNewFileInput] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creatingBusy, setCreatingBusy] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncAllStatus, setSyncAllStatus] = useState<string | null>(null);

  const diffStats = useMemo(() => {
    if (savedRobotYaml === workingRobotYaml) {
      return { added: 0, removed: 0, dirty: false };
    }
    const lines = computeLineDiff(savedRobotYaml, workingRobotYaml);
    let added = 0;
    let removed = 0;
    for (const line of lines) {
      if (line.kind === "add") added += 1;
      else if (line.kind === "remove") removed += 1;
    }
    return { added, removed, dirty: added > 0 || removed > 0 };
  }, [savedRobotYaml, workingRobotYaml]);

  const isIdeSynced = Boolean(projectSync?.enabled);
  const rootDisplayName =
    isIdeSynced && projectSync?.projectDirName ? projectSync.projectDirName : machineSlug;

  const mergedRoutes = useMemo(() => {
    const byPath = new Map<
      string,
      { readonly path: string; readonly onIde: boolean; readonly localDraft: boolean; readonly valid: boolean }
    >();
    if (projectSync?.enabled) {
      for (const rt of projectSync.routes) {
        byPath.set(rt.path, {
          path: rt.path,
          onIde: true,
          localDraft: false,
          valid: rt.valid,
        });
      }
    }
    for (const item of Object.values(workspaceFiles)) {
      if (item.kind !== "route") continue;
      const existing = byPath.get(item.path);
      if (existing) {
        byPath.set(item.path, { ...existing, localDraft: true });
      } else {
        byPath.set(item.path, {
          path: item.path,
          onIde: false,
          localDraft: true,
          valid: validateRouteYamlContent(item.content).ok,
        });
      }
    }
    return Array.from(byPath.values()).sort((a, b) => a.path.localeCompare(b.path));
  }, [projectSync, workspaceFiles]);

  const mergedScenes = useMemo(() => {
    const byPath = new Map<
      string,
      { readonly path: string; readonly onIde: boolean; readonly localDraft: boolean; readonly valid: boolean }
    >();
    if (projectSync?.enabled) {
      for (const sc of projectSync.scenes) {
        const prev = byPath.get(sc.file);
        byPath.set(sc.file, {
          path: sc.file,
          onIde: true,
          localDraft: false,
          valid: prev ? prev.valid && sc.valid : sc.valid,
        });
      }
    }
    for (const item of Object.values(workspaceFiles)) {
      if (item.kind !== "scene") continue;
      const existing = byPath.get(item.path);
      if (existing) {
        byPath.set(item.path, { ...existing, localDraft: true });
      } else {
        byPath.set(item.path, {
          path: item.path,
          onIde: false,
          localDraft: true,
          valid: true,
        });
      }
    }
    return Array.from(byPath.values()).sort((a, b) => a.path.localeCompare(b.path));
  }, [projectSync, workspaceFiles]);

  const generatedIds: readonly CodeFileId[] = environmentEditable
    ? ["machine_v3_yaml", "machine_v3_json", "graph_yaml", "python_sdk"]
    : ["machine_v3_yaml", "machine_v3_json", "graph_yaml", "environment_yaml", "python_sdk"];

  const previewNewPath = useMemo(() => {
    if (!creatingKind || !newFileInput.trim()) return null;
    const normalized = normalizeWorkspaceFilePath(creatingKind, newFileInput);
    return normalized.ok ? normalized.path : null;
  }, [creatingKind, newFileInput]);

  async function handleConfirmCreate() {
    if (!creatingKind || !onCreateWorkspaceFile) return;
    const normalized = normalizeWorkspaceFilePath(creatingKind, newFileInput);
    if (!normalized.ok) {
      setCreateError(normalized.error);
      return;
    }
    setCreatingBusy(true);
    setCreateError(null);
    try {
      const res = await onCreateWorkspaceFile(creatingKind, normalized.slug);
      if (!res.ok) {
        setCreateError(res.error ?? `Could not create ${normalized.path}.`);
        return;
      }
      setCreatingKind(null);
      setNewFileInput("");
      setCreateError(null);
      if (res.path) {
        onSelectIdeFile?.(res.path);
      }
    } finally {
      setCreatingBusy(false);
    }
  }

  async function handleClickSyncAll() {
    if (!onSyncAllToIde) return;
    setSyncingAll(true);
    setSyncAllStatus(null);
    try {
      const res = await onSyncAllToIde();
      setSyncAllStatus(res.message);
    } finally {
      setSyncingAll(false);
    }
  }

  function toggleFolder(key: "config" | "routes" | "scenes" | "generated") {
    setExpandedFolders((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function renderFileButton(id: CodeFileId, trailing: ReactNode) {
    const meta = CODE_FILE_DESCRIPTORS[id];
    const Icon = fileIcon(id);
    const active = activeIdeFilePath === null && activeFile === id;
    return (
      <button
        key={id}
        type="button"
        title={meta.description}
        onClick={() => {
          onSelectIdeFile?.(null);
          onSelectFile(id);
        }}
        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors duration-150 ${
          active
            ? "bg-blue-50 font-semibold text-[#1d4ed8] ring-1 ring-blue-200"
            : "text-slate-700 hover:bg-[#f4f5f6]"
        }`}
      >
        <span className="inline-flex min-w-0 items-center gap-2 font-mono text-[11px]">
          <Icon
            className={`h-3.5 w-3.5 shrink-0 ${active ? "text-[#2563eb]" : "text-slate-400"}`}
            aria-hidden="true"
          />
          <span className="truncate">{meta.filename}</span>
        </span>
        <span className="shrink-0">{trailing}</span>
      </button>
    );
  }

  function renderInlineCreator(kind: WorkspaceCustomFileKind) {
    if (creatingKind !== kind) return null;
    return (
      <div className="mt-1 space-y-1.5 rounded-lg border border-blue-200 bg-blue-50/50 p-2">
        <div className="flex items-center gap-1">
          <input
            type="text"
            autoFocus
            aria-label={kind === "route" ? "New route file name" : "New scene file name"}
            value={newFileInput}
            onChange={(e) => {
              setNewFileInput(e.target.value);
              if (createError) setCreateError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleConfirmCreate();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setCreatingKind(null);
                setNewFileInput("");
                setCreateError(null);
              }
            }}
            placeholder={kind === "route" ? "e.g. main_cycle" : "e.g. inspection_cell"}
            className="min-w-0 flex-1 rounded-md border border-[#d6dae0] bg-white px-2 py-1 font-mono text-[11px] text-[#111317] outline-none focus:border-[#2563eb]"
          />
          <button
            type="button"
            disabled={creatingBusy}
            onClick={() => {
              void handleConfirmCreate();
            }}
            className="rounded-md bg-[#111317] px-2 py-1 text-[10px] font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            Add
          </button>
          <button
            type="button"
            aria-label={`Cancel new ${kind}`}
            onClick={() => {
              setCreatingKind(null);
              setNewFileInput("");
              setCreateError(null);
            }}
            className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
        {previewNewPath && !createError && (
          <p className="font-mono text-[9.5px] text-slate-500">
            Will create <span className="font-semibold text-[#111317]">{previewNewPath}</span>
            {isIdeSynced ? ` in ${rootDisplayName}/` : " (ready for IDE sync)"}
          </p>
        )}
        {createError && (
          <p role="alert" className="text-[10px] font-medium text-rose-700">
            {createError}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-3.5 overflow-y-auto p-3.5 text-xs">
      <div role="tree" aria-label="Machine file organization tree" className="space-y-3">
        {/* Project Root Card + Direct IDE Apply / Sync Controls */}
        <div className="space-y-2 rounded-lg border border-[#e2e5e9] bg-[#fafafa] p-2.5 text-[#111317]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px] font-semibold">
              <FolderCode
                className={`h-3.5 w-3.5 shrink-0 ${isIdeSynced ? "text-emerald-600" : "text-slate-500"}`}
                aria-hidden="true"
              />
              <span className="truncate">{rootDisplayName}/</span>
            </span>
            {isIdeSynced ? (
              <span className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                IDE synced
              </span>
            ) : (
              <span className="shrink-0 rounded-md border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                local-first
              </span>
            )}
          </div>

          {(onSyncAllToIde || onExportProjectBundle || onOpenConnect) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {isIdeSynced && onSyncAllToIde ? (
                <button
                  type="button"
                  disabled={syncingAll}
                  aria-label="Sync all project files to IDE"
                  onClick={() => {
                    void handleClickSyncAll();
                  }}
                  className={studioButtonClass("primary", "xs", "flex-1 justify-center")}
                >
                  <RefreshCw
                    className={`h-3 w-3 ${syncingAll ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  {syncingAll ? "Syncing…" : "Sync All → IDE"}
                </button>
              ) : (
                <>
                  {onOpenConnect && (
                    <button
                      type="button"
                      aria-label="Connect local IDE for 2-way sync"
                      onClick={onOpenConnect}
                      className={studioButtonClass("primary", "xs", "flex-1 justify-center")}
                    >
                      <Link2 className="h-3 w-3" aria-hidden="true" />
                      Apply to IDE
                    </button>
                  )}
                  {onExportProjectBundle && (
                    <button
                      type="button"
                      aria-label="Export complete project folder bundle"
                      title="Download a self-contained Python script to create this entire folder tree in your local IDE"
                      onClick={onExportProjectBundle}
                      className={studioButtonClass("secondary", "xs", "justify-center")}
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      Bundle
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {syncAllStatus && (
            <p
              role="status"
              className="rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-1 font-mono text-[9.5px] text-emerald-800"
            >
              {syncAllStatus}
            </p>
          )}
        </div>

        {/* Group 1: ROOT SOURCE CONFIGS (Editable · 2-Way IDE Sync) */}
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => toggleFolder("config")}
            className="flex w-full items-center justify-between px-1 py-0.5 text-left font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase hover:text-slate-600"
          >
            <span className="inline-flex items-center gap-1">
              {expandedFolders.config ? (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
              )}
              {isIdeSynced ? "Synced IDE Project Files" : "Source · Editable"}
            </span>
            <span className="text-[9px] text-slate-400">3</span>
          </button>

          {expandedFolders.config && (
            <div className="space-y-0.5 pl-1">
              {renderFileButton(
                "robot_v2",
                <span className="inline-flex items-center gap-1.5">
                  {diffStats.dirty && (
                    <span
                      aria-label="Unsaved edits in robot.yaml"
                      title="Unsaved changes (⌘S to save)"
                      className="h-2 w-2 rounded-full bg-amber-500"
                    />
                  )}
                  <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                    {isIdeSynced ? "sync" : "edit"}
                  </span>
                </span>,
              )}
              {environmentEditable &&
                renderFileButton(
                  "environment_yaml",
                  <span className="inline-flex items-center gap-1.5">
                    {envDirty && (
                      <span
                        aria-label="Unsaved edits in environment.yaml"
                        title="Unsaved changes (⌘S to apply)"
                        className="h-2 w-2 rounded-full bg-amber-500"
                      />
                    )}
                    <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                      {isIdeSynced ? "sync" : "edit"}
                    </span>
                  </span>,
                )}
              {renderFileButton(
                "poses_yaml",
                <span className="inline-flex items-center gap-1.5">
                  {posesDirty && (
                    <span
                      aria-label="Unsaved edits in poses.yaml"
                      title="Unsaved changes (⌘S to apply)"
                      className="h-2 w-2 rounded-full bg-amber-500"
                    />
                  )}
                  <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                    {isIdeSynced ? "sync" : "poses"}
                  </span>
                </span>,
              )}
            </div>
          )}
        </div>

        {/* Group 2: routes/ FOLDER (Portable 50 Hz Motion Routes — Offline & IDE Synced) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1 px-1">
            <button
              type="button"
              onClick={() => toggleFolder("routes")}
              className="inline-flex min-w-0 flex-1 items-center gap-1 py-0.5 text-left font-mono text-[10px] font-semibold text-slate-600 hover:text-[#111317]"
            >
              {expandedFolders.routes ? (
                <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              {expandedFolders.routes ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              )}
              <span>routes/</span>
              <span className="ml-0.5 rounded bg-[#f4f5f6] px-1 py-0.2 text-[9px] text-slate-500">
                {mergedRoutes.length}
              </span>
            </button>
            {onCreateWorkspaceFile && (
              <button
                type="button"
                aria-label="New route file"
                title="Create routes/<name>.yaml (MotionRouteSpec v1)"
                onClick={() => {
                  setExpandedFolders((prev) => ({ ...prev, routes: true }));
                  setCreatingKind((prev) => (prev === "route" ? null : "route"));
                  setNewFileInput("");
                  setCreateError(null);
                }}
                className="inline-flex items-center gap-0.5 rounded-md border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-[#1d4ed8]"
              >
                <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                Route
              </button>
            )}
          </div>

          {renderInlineCreator("route")}

          {expandedFolders.routes && (
            <div className="space-y-0.5 pl-2">
              {mergedRoutes.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#e2e5e9] bg-[#fafafa] px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-400">
                  Motion routes live in <code className="font-mono">routes/*.yaml</code> (separate
                  from <code className="font-mono">robot.yaml</code> &amp;{" "}
                  <code className="font-mono">hiyelx.yaml</code>).
                </p>
              ) : (
                mergedRoutes.map((rt) => {
                  const active = activeIdeFilePath === rt.path;
                  const leaf = rt.path.startsWith("routes/") ? rt.path.slice(7) : rt.path;
                  return (
                    <div key={rt.path} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectIdeFile?.(rt.path)}
                        className={`flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 ${
                          active
                            ? "bg-blue-50 font-semibold text-[#1d4ed8] ring-1 ring-blue-200"
                            : "text-slate-700 hover:bg-[#f4f5f6]"
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                          <Waypoints
                            className={`h-3.5 w-3.5 shrink-0 ${
                              !rt.valid
                                ? "text-rose-500"
                                : active
                                  ? "text-[#2563eb]"
                                  : "text-amber-500"
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            <span className="text-slate-400">routes/</span>
                            {leaf}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1">
                          {active && activeCustomFileDirty && (
                            <span
                              aria-label={`Unsaved edits in ${rt.path}`}
                              className="h-2 w-2 rounded-full bg-amber-500"
                            />
                          )}
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[9px] ${
                              rt.onIde
                                ? "bg-emerald-50 font-semibold text-emerald-700"
                                : "bg-[#f4f5f6] text-slate-500"
                            }`}
                          >
                            {rt.onIde ? "route" : "local"}
                          </span>
                        </span>
                      </button>
                      {!rt.onIde && rt.localDraft && onDeleteWorkspaceFile && (
                        <button
                          type="button"
                          aria-label={`Delete local draft ${rt.path}`}
                          title="Delete local draft"
                          onClick={() => onDeleteWorkspaceFile(rt.path)}
                          className="rounded p-1 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Group 3: scenes/ FOLDER (Python HiyelxProgram Scenes — Offline & IDE Synced) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1 px-1">
            <button
              type="button"
              onClick={() => toggleFolder("scenes")}
              className="inline-flex min-w-0 flex-1 items-center gap-1 py-0.5 text-left font-mono text-[10px] font-semibold text-slate-600 hover:text-[#111317]"
            >
              {expandedFolders.scenes ? (
                <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              {expandedFolders.scenes ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              )}
              <span>scenes/</span>
              <span className="ml-0.5 rounded bg-[#f4f5f6] px-1 py-0.2 text-[9px] text-slate-500">
                {mergedScenes.length}
              </span>
            </button>
            {onCreateWorkspaceFile && (
              <button
                type="button"
                aria-label="New scene file"
                title="Create scenes/<name>.py (HiyelxProgram)"
                onClick={() => {
                  setExpandedFolders((prev) => ({ ...prev, scenes: true }));
                  setCreatingKind((prev) => (prev === "scene" ? null : "scene"));
                  setNewFileInput("");
                  setCreateError(null);
                }}
                className="inline-flex items-center gap-0.5 rounded-md border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-[#1d4ed8]"
              >
                <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                Scene
              </button>
            )}
          </div>

          {renderInlineCreator("scene")}

          {expandedFolders.scenes && (
            <div className="space-y-0.5 pl-2">
              {mergedScenes.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#e2e5e9] bg-[#fafafa] px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-400">
                  Python programs live in <code className="font-mono">scenes/*.py</code> — runnable
                  in IDE and auto-discovered in Operate.
                </p>
              ) : (
                mergedScenes.map((sc) => {
                  const active = activeIdeFilePath === sc.path;
                  const leaf = sc.path.startsWith("scenes/") ? sc.path.slice(7) : sc.path;
                  return (
                    <div key={sc.path} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectIdeFile?.(sc.path)}
                        className={`flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 ${
                          active
                            ? "bg-blue-50 font-semibold text-[#1d4ed8] ring-1 ring-blue-200"
                            : "text-slate-700 hover:bg-[#f4f5f6]"
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                          <Terminal
                            className={`h-3.5 w-3.5 shrink-0 ${
                              !sc.valid
                                ? "text-rose-500"
                                : active
                                  ? "text-[#2563eb]"
                                  : "text-emerald-600"
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            <span className="text-slate-400">scenes/</span>
                            {leaf}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1">
                          {active && activeCustomFileDirty && (
                            <span
                              aria-label={`Unsaved edits in ${sc.path}`}
                              className="h-2 w-2 rounded-full bg-amber-500"
                            />
                          )}
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[9px] ${
                              sc.onIde
                                ? "bg-emerald-50 font-semibold text-emerald-700"
                                : "bg-[#f4f5f6] text-slate-500"
                            }`}
                          >
                            {sc.onIde ? "py" : "local"}
                          </span>
                        </span>
                      </button>
                      {!sc.onIde && sc.localDraft && onDeleteWorkspaceFile && (
                        <button
                          type="button"
                          aria-label={`Delete local draft ${sc.path}`}
                          title="Delete local draft"
                          onClick={() => onDeleteWorkspaceFile(sc.path)}
                          className="rounded p-1 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Group 4: GENERATED & AUTO-COMPILED ARTIFACTS (Read-Only in Studio) */}
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => toggleFolder("generated")}
            className="flex w-full items-center justify-between px-1 py-0.5 text-left font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase hover:text-slate-600"
          >
            <span className="inline-flex items-center gap-1">
              {expandedFolders.generated ? (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
              )}
              Generated · Read-Only
            </span>
            <span className="text-[9px] text-slate-400">{generatedIds.length}</span>
          </button>
          {expandedFolders.generated && (
            <div className="space-y-0.5 pl-1">
              {generatedIds.map((id) =>
                renderFileButton(
                  id,
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[9px] ${
                      id === "machine_v3_yaml" && isIdeSynced
                        ? "bg-emerald-50 font-semibold text-emerald-700"
                        : "bg-[#f4f5f6] text-slate-500"
                    }`}
                  >
                    {id === "machine_v3_yaml" && isIdeSynced
                      ? "v3 · sync"
                      : CODE_FILE_DESCRIPTORS[id].tag}
                  </span>,
                ),
              )}
            </div>
          )}
        </div>

        {/* Group 5: REVIEW (Diff) */}
        <div className="space-y-1">
          <p className="px-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
            Review
          </p>
          {renderFileButton(
            "diff",
            diffStats.dirty ? (
              <span className="inline-flex items-center gap-1 font-mono text-[9px] font-semibold">
                <span className="rounded-md bg-emerald-50 px-1 py-0.5 text-emerald-700">
                  +{diffStats.added}
                </span>
                <span className="rounded-md bg-rose-50 px-1 py-0.5 text-rose-700">
                  -{diffStats.removed}
                </span>
              </span>
            ) : (
              <span className="rounded-md bg-[#f4f5f6] px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                clean
              </span>
            ),
          )}
        </div>
      </div>

      {/* Fail-Closed Validation Status Card */}
      <div className={studioCardClass(false, "bg-[#fafafa] p-3")}>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[9.5px] font-semibold text-slate-500 uppercase">
            Schema Validator
          </span>
          {schemaValid && dagValid ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Valid
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-rose-700">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {diagnostics.length > 0 ? `${diagnostics.length} errors` : "DAG Cycle"}
            </span>
          )}
        </div>

        {diagnostics.length > 0 ? (
          <ul role="alert" className="mt-2 space-y-1.5">
            {diagnostics.map((diag, idx) => (
              <li
                key={`${diag.path}-${idx}`}
                className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[10.5px] text-rose-700"
              >
                <span className="font-mono font-semibold">{diag.path}</span>: {diag.message}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
            Schema v2 validated live. Edits sync with Builder and Operate.
          </p>
        )}
      </div>

      {/* Direct Docs Link */}
      <a
        href={STUDIO_DOCS_URL}
        target="_blank"
        rel="noreferrer"
        className={studioButtonClass("secondary", "sm", "w-full justify-between")}
      >
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          hiyelx.com/documents
        </span>
        <ExternalLink className="h-3 w-3 text-slate-400" aria-hidden="true" />
      </a>
    </div>
  );
}

export interface CodeEditorStageProps {
  readonly machineSlug: string;
  readonly activeFile: CodeFileId;
  readonly activeIdeFilePath?: string | null;
  readonly projectSync?: ProjectFolderSyncState | null;
  readonly workspaceFiles?: WorkspaceCustomFileMap;
  readonly robotYaml: string;
  readonly savedRobotYaml: string;
  readonly graphYaml: string;
  readonly environmentYaml: string;
  readonly posesYaml?: string;
  readonly environmentScene?: SharedSimulationScene | null;
  readonly compiledYamlV3: string;
  readonly compiledJsonV3: string;
  readonly pythonSdkCode: string;
  readonly schemaValid: boolean;
  readonly dagValid: boolean;
  readonly diagnosticCount: number;
  readonly diagnostics?: readonly ConfigValidationDiagnostic[];
  readonly customDesigns?: readonly LibraryDesignDetail[];
  readonly onYamlChange: (nextYaml: string) => void;
  readonly onSaveRobotYaml?: () =>
    | Promise<{ readonly ok: boolean; readonly message?: string } | void>
    | { readonly ok: boolean; readonly message?: string }
    | void;
  readonly onChangeEnvironmentScene?: (nextScene: SharedSimulationScene) => void;
  readonly onApplyPosesYaml?: (
    yamlText: string,
  ) => { readonly ok: boolean; readonly error?: string };
  readonly onReadProjectFile?: (
    filename: string,
  ) => Promise<{
    readonly ok: boolean;
    readonly content?: string;
    readonly sha256?: string | null;
    readonly error?: string;
  }>;
  readonly onWriteProjectFile?: (
    filename: string,
    content: string,
    overwrite?: boolean,
  ) => Promise<{ readonly ok: boolean; readonly conflict?: boolean; readonly error?: string }>;
  readonly onSaveWorkspaceFile?: (
    relPath: string,
    content: string,
  ) =>
    | Promise<{ readonly ok: boolean; readonly syncedToIde?: boolean; readonly error?: string }>
    | { readonly ok: boolean; readonly syncedToIde?: boolean; readonly error?: string };
  readonly onDirtyStateChange?: (state: {
    readonly envDirty: boolean;
    readonly posesDirty: boolean;
    readonly customDirty: boolean;
  }) => void;
  readonly onRevertYaml: () => void;
  readonly onCopy: (key: string, text: string) => void;
  readonly copiedKey: string | null;
  readonly onExport: (filename: string, content: string) => void;
  readonly onOpenEnvironmentInBuilder: () => void;
  readonly onOpenCustomRobotUrdf?: () => void;
  readonly onOpenOperate?: () => void;
}

export function CodeEditorStage({
  machineSlug,
  activeFile,
  activeIdeFilePath = null,
  projectSync = null,
  workspaceFiles = {},
  robotYaml,
  savedRobotYaml,
  graphYaml,
  environmentYaml,
  posesYaml = 'schema_version: "1"\nkind: hiyelx.saved_poses\nposes: []\n',
  environmentScene = null,
  compiledYamlV3,
  compiledJsonV3,
  pythonSdkCode,
  schemaValid,
  dagValid,
  diagnosticCount,
  diagnostics = [],
  customDesigns = [],
  onYamlChange,
  onSaveRobotYaml,
  onChangeEnvironmentScene,
  onApplyPosesYaml,
  onReadProjectFile,
  onWriteProjectFile,
  onSaveWorkspaceFile,
  onDirtyStateChange,
  onRevertYaml,
  onCopy,
  copiedKey,
  onExport,
  onOpenEnvironmentInBuilder,
  onOpenCustomRobotUrdf,
  onOpenOperate,
}: CodeEditorStageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [editorTheme, setEditorTheme] = useState<"light" | "dark">("light");
  const [rightPane, setRightPane] = useState<RightPaneMode>("preview");
  const [guideTopic, setGuideTopic] = useState<GuideTopic>("robot_yaml");
  const [envDraft, setEnvDraft] = useState(environmentYaml);
  const [envDirty, setEnvDirty] = useState(false);
  const [posesDraft, setPosesDraft] = useState(posesYaml);
  const [posesDirty, setPosesDirty] = useState(false);
  const [posesError, setPosesError] = useState<string | null>(null);
  const [ideDraftState, setIdeDraftState] = useState<{
    readonly path: string;
    readonly value: string;
    readonly dirty: boolean;
  } | null>(null);
  const [ideFileLoading, setIdeFileLoading] = useState(false);
  const [ideFileMessage, setIdeFileMessage] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{
    readonly tone: "success" | "error" | "info";
    readonly text: string;
  } | null>(null);

  const meta = CODE_FILE_DESCRIPTORS[activeFile];
  const isIdeSynced = Boolean(projectSync?.enabled);
  const rootDisplayName =
    isIdeSynced && projectSync?.projectDirName ? projectSync.projectDirName : machineSlug;
  const isIdeFileActive = Boolean(activeIdeFilePath);
  const isRouteFileActive = Boolean(activeIdeFilePath?.startsWith("routes/"));
  const isEnvEditable =
    !isIdeFileActive && activeFile === "environment_yaml" && Boolean(onChangeEnvironmentScene);
  const isPosesEditable =
    !isIdeFileActive && activeFile === "poses_yaml" && Boolean(onApplyPosesYaml);
  const activeLocalFileContent = activeIdeFilePath
    ? (workspaceFiles[activeIdeFilePath]?.content ?? null)
    : null;
  const ideFileDirty = Boolean(
    activeIdeFilePath && ideDraftState?.path === activeIdeFilePath && ideDraftState.dirty,
  );
  const effectiveIdeFileDraft = !activeIdeFilePath
    ? ""
    : ideDraftState?.path === activeIdeFilePath
      ? ideDraftState.value
      : !isIdeSynced && activeLocalFileContent !== null
        ? activeLocalFileContent
        : "";
  const isDirty = isIdeFileActive
    ? ideFileDirty
    : activeFile === "environment_yaml"
      ? envDirty
      : activeFile === "poses_yaml"
        ? posesDirty
        : robotYaml !== savedRobotYaml;

  useEffect(() => {
    onDirtyStateChange?.({
      envDirty,
      posesDirty,
      customDirty: ideFileDirty,
    });
  }, [envDirty, ideFileDirty, onDirtyStateChange, posesDirty]);

  useEffect(() => {
    if (!envDirty) setEnvDraft(environmentYaml);
  }, [environmentYaml, envDirty]);

  useEffect(() => {
    if (!posesDirty) {
      setPosesDraft(posesYaml);
      setPosesError(null);
    }
  }, [posesYaml, posesDirty]);

  const workspaceFilesRef = useRef(workspaceFiles);
  workspaceFilesRef.current = workspaceFiles;
  const onReadProjectFileRef = useRef(onReadProjectFile);
  onReadProjectFileRef.current = onReadProjectFile;

  useEffect(() => {
    if (!activeIdeFilePath) return;
    let cancelled = false;
    setIdeFileMessage(null);

    const readFile = onReadProjectFileRef.current;
    if (isIdeSynced && readFile) {
      setIdeFileLoading(true);
      void readFile(activeIdeFilePath).then((res) => {
        if (cancelled) return;
        setIdeFileLoading(false);
        if (res.ok && res.content !== undefined) {
          const loadedContent = res.content;
          setIdeDraftState((prev) =>
            prev && prev.path === activeIdeFilePath && prev.dirty
              ? prev
              : { path: activeIdeFilePath, value: loadedContent, dirty: false },
          );
        } else if (workspaceFilesRef.current[activeIdeFilePath]) {
          const fallbackContent = workspaceFilesRef.current[activeIdeFilePath]!.content;
          setIdeDraftState((prev) =>
            prev && prev.path === activeIdeFilePath && prev.dirty
              ? prev
              : { path: activeIdeFilePath, value: fallbackContent, dirty: false },
          );
          setIdeFileMessage(
            `Opened local draft ${activeIdeFilePath} — press ⌘S / Ctrl+S to write into ${rootDisplayName}/.`,
          );
        } else {
          setIdeDraftState((prev) =>
            prev && prev.path === activeIdeFilePath && prev.dirty
              ? prev
              : { path: activeIdeFilePath, value: "", dirty: false },
          );
          setIdeFileMessage(res.error ?? `Unable to read ${activeIdeFilePath}.`);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    setIdeFileLoading(false);
    return () => {
      cancelled = true;
    };
  }, [activeIdeFilePath, isIdeSynced, rootDisplayName]);

  useEffect(() => {
    if (activeFile === "environment_yaml") setGuideTopic("environment");
    else if (activeFile === "python_sdk" || activeIdeFilePath?.endsWith(".py"))
      setGuideTopic("python");
    else if (activeFile === "robot_v2") setGuideTopic("robot_yaml");
  }, [activeFile, activeIdeFilePath]);

  const envValidation = useMemo(() => parseEnvironmentYaml(envDraft), [envDraft]);
  const routeValidation = useMemo(
    () => (isRouteFileActive ? validateRouteYamlContent(effectiveIdeFileDraft) : { ok: true as const }),
    [effectiveIdeFileDraft, isRouteFileActive],
  );

  const activeContent = useMemo(() => {
    if (activeIdeFilePath) return effectiveIdeFileDraft;
    switch (activeFile) {
      case "robot_v2":
        return robotYaml;
      case "graph_yaml":
        return graphYaml;
      case "environment_yaml":
        return isEnvEditable ? envDraft : environmentYaml;
      case "poses_yaml":
        return isPosesEditable ? posesDraft : posesYaml;
      case "machine_v3_yaml":
        return compiledYamlV3;
      case "machine_v3_json":
        return compiledJsonV3;
      case "python_sdk":
        return pythonSdkCode;
      case "diff":
        return "";
    }
  }, [
    activeFile,
    activeIdeFilePath,
    compiledJsonV3,
    compiledYamlV3,
    effectiveIdeFileDraft,
    envDraft,
    environmentYaml,
    graphYaml,
    isEnvEditable,
    isPosesEditable,
    posesDraft,
    posesYaml,
    pythonSdkCode,
    robotYaml,
  ]);

  const lines = useMemo(
    () => (activeContent.length > 0 ? activeContent.split("\n") : []),
    [activeContent],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchedLines = useMemo(() => {
    const matched = new Set<number>();
    if (!normalizedQuery || activeFile === "diff") return matched;
    lines.forEach((line, idx) => {
      if (line.toLowerCase().includes(normalizedQuery)) {
        matched.add(idx + 1);
      }
    });
    return matched;
  }, [activeFile, lines, normalizedQuery]);

  const errorLines = useMemo(() => {
    const set = new Set<number>();
    if (activeFile === "robot_v2") {
      for (const diag of diagnostics) {
        if (typeof diag.line === "number" && diag.line > 0) set.add(diag.line);
      }
    }
    return set;
  }, [activeFile, diagnostics]);

  const robotPreview = useMemo(() => {
    if (rightPane !== "preview" || activeFile === "diff") return null;
    if (activeFile === "environment_yaml") return null;
    return buildRobotPreviewFromYaml(robotYaml, customDesigns);
  }, [activeFile, customDesigns, rightPane, robotYaml]);

  const previewScene =
    activeFile === "environment_yaml" && envValidation.ok ? envValidation.scene : environmentScene;

  const exportFilename = useMemo(() => {
    if (activeIdeFilePath) {
      return activeIdeFilePath.split("/").pop() ?? activeIdeFilePath;
    }
    switch (activeFile) {
      case "machine_v3_json":
        return "hiyelx.json";
      case "machine_v3_yaml":
        return "hiyelx.yaml";
      case "python_sdk":
        return `${machineSlug}_sdk.py`;
      case "environment_yaml":
        return "environment.yaml";
      case "poses_yaml":
        return "poses.yaml";
      case "graph_yaml":
        return "graph.yaml";
      default:
        return "robot.yaml";
    }
  }, [activeFile, activeIdeFilePath, machineSlug]);

  function flashFeedback(tone: "success" | "error" | "info", text: string) {
    setSaveFeedback({ tone, text });
  }

  function handleApplyEnvDraft(): boolean {
    if (!onChangeEnvironmentScene) return false;
    if (!envValidation.ok) {
      flashFeedback("error", envValidation.error);
      return false;
    }
    onChangeEnvironmentScene(syncPrimaryDropZone(envValidation.scene));
    setEnvDirty(false);
    flashFeedback(
      "success",
      isIdeSynced
        ? `Saved environment.yaml → ${rootDisplayName}/ (⌘S)`
        : "Saved environment.yaml (⌘S)",
    );
    return true;
  }

  function handleApplyPosesDraft(): boolean {
    if (!onApplyPosesYaml) return false;
    const res = onApplyPosesYaml(posesDraft);
    if (res.ok) {
      setPosesError(null);
      setPosesDirty(false);
      flashFeedback(
        "success",
        isIdeSynced
          ? `Saved poses.yaml → ${rootDisplayName}/ (⌘S)`
          : "Saved poses.yaml (⌘S)",
      );
      return true;
    }
    const errText = res.error ?? "Invalid poses.yaml";
    setPosesError(errText);
    flashFeedback("error", errText);
    return false;
  }

  async function handleSaveRobotDraft(): Promise<boolean> {
    if (!schemaValid || !dagValid) {
      flashFeedback(
        "error",
        "Cannot save robot.yaml — resolve schema or DAG errors first.",
      );
      return false;
    }
    if (!onSaveRobotYaml) return false;
    const res = await onSaveRobotYaml();
    if (res && typeof res === "object" && "ok" in res && !res.ok) {
      flashFeedback("error", res.message ?? "Failed to save robot.yaml.");
      return false;
    }
    const customMsg = res && typeof res === "object" && res.message ? res.message : null;
    flashFeedback(
      "success",
      customMsg ??
        (isIdeSynced
          ? `Saved robot.yaml & hiyelx.yaml → ${rootDisplayName}/ (⌘S)`
          : "Saved robot.yaml (⌘S)"),
    );
    return true;
  }

  async function handleSaveIdeFileDraft(): Promise<boolean> {
    if (!activeIdeFilePath) return false;
    if (isRouteFileActive && !routeValidation.ok) {
      setIdeFileMessage(routeValidation.error);
      flashFeedback("error", routeValidation.error);
      return false;
    }
    if (onSaveWorkspaceFile) {
      const res = await onSaveWorkspaceFile(activeIdeFilePath, effectiveIdeFileDraft);
      if (res.ok) {
        setIdeDraftState({
          path: activeIdeFilePath,
          value: effectiveIdeFileDraft,
          dirty: false,
        });
        const msg = res.syncedToIde
          ? `Saved ${activeIdeFilePath} to ${rootDisplayName}/ (⌘S)`
          : `Saved ${activeIdeFilePath} in Studio workspace (⌘S · Ready for IDE sync)`;
        setIdeFileMessage(msg);
        flashFeedback("success", msg);
        return true;
      }
      const errMsg = res.error ?? `Failed to save ${activeIdeFilePath}`;
      setIdeFileMessage(errMsg);
      flashFeedback("error", errMsg);
      return false;
    }
    if (!onWriteProjectFile) return false;
    const res = await onWriteProjectFile(activeIdeFilePath, effectiveIdeFileDraft, true);
    if (res.ok) {
      setIdeDraftState({
        path: activeIdeFilePath,
        value: effectiveIdeFileDraft,
        dirty: false,
      });
      const msg = `Saved ${activeIdeFilePath} to ${rootDisplayName}/`;
      setIdeFileMessage(msg);
      flashFeedback("success", `${msg} (⌘S)`);
      return true;
    }
    const errMsg = res.error ?? `Failed to save ${activeIdeFilePath}`;
    setIdeFileMessage(errMsg);
    flashFeedback("error", errMsg);
    return false;
  }

  async function handleSaveActiveFile(): Promise<void> {
    if (isIdeFileActive) {
      await handleSaveIdeFileDraft();
      return;
    }
    if (activeFile === "robot_v2") {
      await handleSaveRobotDraft();
      return;
    }
    if (activeFile === "environment_yaml" && isEnvEditable) {
      handleApplyEnvDraft();
      return;
    }
    if (activeFile === "poses_yaml" && isPosesEditable) {
      handleApplyPosesDraft();
      return;
    }
    if (robotYaml !== savedRobotYaml && schemaValid && dagValid && onSaveRobotYaml) {
      await handleSaveRobotDraft();
      return;
    }
    flashFeedback(
      "info",
      `${meta.filename} is auto-generated from robot.yaml — workspace is up to date.`,
    );
  }

  const handleSaveActiveFileRef = useRef(handleSaveActiveFile);
  handleSaveActiveFileRef.current = handleSaveActiveFile;

  // Document-level Cmd+S / Ctrl+S handler inside Configure -> Code so pressing Cmd+S anywhere
  // (sidebar, toolbar, read-only preview, or editor) saves cleanly and never triggers browser "Save Page As...".
  useEffect(() => {
    function onDocumentKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleSaveActiveFileRef.current();
      }
    }
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => document.removeEventListener("keydown", onDocumentKeyDown);
  }, []);

  const Icon = isIdeFileActive
    ? activeIdeFilePath?.endsWith(".py")
      ? Terminal
      : Waypoints
    : fileIcon(activeFile);
  const showRightPane = rightPane !== "off" && !isIdeFileActive && activeFile !== "diff";
  const activeLanguageLabel = isIdeFileActive
    ? activeIdeFilePath?.endsWith(".py")
      ? "Python"
      : "YAML"
    : meta.language;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white text-[#111317]">
      {/* Clean Light Studio IDE Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#e2e5e9] bg-[#fafafa] px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Icon className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" aria-hidden="true" />
            <span className="truncate font-mono text-xs font-semibold text-[#111317]">
              {rootDisplayName}/{activeIdeFilePath ?? meta.relativePath}
            </span>
            {isIdeSynced &&
              (isIdeFileActive ||
                activeFile === "robot_v2" ||
                activeFile === "environment_yaml" ||
                activeFile === "poses_yaml" ||
                activeFile === "machine_v3_yaml") && (
                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700">
                  2-Way IDE Sync
                </span>
              )}
            {isIdeFileActive || activeFile === "robot_v2" || isEnvEditable || isPosesEditable ? (
              <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-emerald-700">
                Editable Source
              </span>
            ) : activeFile === "diff" ? (
              <span className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#1d4ed8]">
                Unified Diff
              </span>
            ) : (
              <span className="rounded-md border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9.5px] text-slate-600">
                Read-only
              </span>
            )}
            {isDirty && (
              <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-amber-800">
                Unsaved
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500">
            {isIdeFileActive
              ? isIdeSynced
                ? `Live file inside ${rootDisplayName}/${activeIdeFilePath} — press ⌘S / Ctrl+S to save straight to your IDE folder.`
                : `Workspace file ${rootDisplayName}/${activeIdeFilePath} — press ⌘S / Ctrl+S to save locally (syncs automatically when IDE connects).`
              : meta.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeFile !== "diff" && (
            <div className="flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-2 py-1 focus-within:border-[#2563eb]">
              <Search className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                aria-label="Search in code file"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Find in file…"
                className="w-28 bg-transparent font-mono text-[11px] text-[#111317] placeholder:text-slate-400 outline-none sm:w-36"
              />
              {normalizedQuery.length > 0 && (
                <>
                  <span className="font-mono text-[10px] font-medium text-[#2563eb]">
                    {matchedLines.size} {matchedLines.size === 1 ? "match" : "matches"}
                  </span>
                  <button
                    type="button"
                    aria-label="Clear code search"
                    onClick={() => setSearchQuery("")}
                    className="rounded p-0.5 text-slate-400 hover:bg-[#f4f5f6] hover:text-[#111317]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}

          {activeFile !== "diff" && (
            <StudioTabBar<RightPaneMode>
              ariaLabel="Code companion pane"
              size="xs"
              activeId={rightPane}
              onChange={setRightPane}
              tabs={[
                { id: "preview", label: "Preview", icon: <Eye className="h-3 w-3" aria-hidden="true" /> },
                { id: "guide", label: "Code Guide", icon: <BookOpen className="h-3 w-3" aria-hidden="true" /> },
                { id: "off", label: "Hide", icon: <PanelRightClose className="h-3 w-3" aria-hidden="true" /> },
              ]}
            />
          )}

          {activeFile !== "diff" && (
            <button
              type="button"
              aria-label={editorTheme === "light" ? "Switch editor to dark theme" : "Switch editor to light theme"}
              title={editorTheme === "light" ? "Dark editor" : "Light editor"}
              onClick={() => setEditorTheme((t) => (t === "light" ? "dark" : "light"))}
              className={studioButtonClass("secondary", "xs", "px-2")}
            >
              {editorTheme === "light" ? (
                <Moon className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Sun className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          )}

          {!isIdeFileActive && activeFile === "robot_v2" && onSaveRobotYaml && (
            <button
              type="button"
              aria-label="Save active code file"
              title="Save robot.yaml (⌘S / Ctrl+S)"
              disabled={!schemaValid || !dagValid || (!isDirty && !isIdeSynced)}
              onClick={() => {
                void handleSaveRobotDraft();
              }}
              className={studioButtonClass("primary", "xs", "font-semibold")}
            >
              <Save className="h-3 w-3" aria-hidden="true" />
              {isDirty ? "Save · ⌘S" : isIdeSynced ? "Sync · ⌘S" : "Saved"}
            </button>
          )}

          {activeFile === "environment_yaml" && !isIdeFileActive && (
            <>
              {isEnvEditable && envDirty && (
                <button
                  type="button"
                  title="Apply environment.yaml (⌘S / Ctrl+S)"
                  disabled={!envValidation.ok}
                  onClick={handleApplyEnvDraft}
                  className={studioButtonClass("primary", "xs", "font-semibold")}
                >
                  Apply Scene
                </button>
              )}
              <button
                type="button"
                onClick={onOpenEnvironmentInBuilder}
                className={studioButtonClass("secondary", "xs")}
              >
                Edit Scene
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </>
          )}

          {isPosesEditable && (
            <button
              type="button"
              title="Apply poses.yaml (⌘S / Ctrl+S)"
              disabled={!posesDirty}
              onClick={handleApplyPosesDraft}
              className={studioButtonClass("primary", "xs")}
            >
              <Save className="h-3 w-3" aria-hidden="true" />
              Apply poses.yaml
            </button>
          )}

          {isIdeFileActive && (onSaveWorkspaceFile || onWriteProjectFile) && (
            <button
              type="button"
              title={
                isIdeSynced
                  ? "Save to IDE (⌘S / Ctrl+S)"
                  : "Save workspace file (⌘S / Ctrl+S)"
              }
              disabled={
                !ideFileDirty || ideFileLoading || (isRouteFileActive && !routeValidation.ok)
              }
              onClick={() => {
                void handleSaveIdeFileDraft();
              }}
              className={studioButtonClass("primary", "xs")}
            >
              <Save className="h-3 w-3" aria-hidden="true" />
              {isIdeSynced && onWriteProjectFile ? "Save to IDE" : "Save File"}
            </button>
          )}

          {!isIdeFileActive && activeFile === "robot_v2" && isDirty && (
            <button
              type="button"
              onClick={onRevertYaml}
              className={studioButtonClass("danger", "xs")}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Revert
            </button>
          )}

          {activeFile !== "diff" && (
            <>
              <button
                type="button"
                onClick={() => onCopy(activeIdeFilePath ?? activeFile, activeContent)}
                className={studioButtonClass("secondary", "xs")}
              >
                {copiedKey === (activeIdeFilePath ?? activeFile) ? (
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedKey === (activeIdeFilePath ?? activeFile) ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => onExport(exportFilename, activeContent)}
                className={studioButtonClass("secondary", "xs")}
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                Export
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Split Workspace: Editor Left + Optional Live Preview / Code Guide Right */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {isIdeFileActive && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {ideFileLoading ? (
                <div className="flex flex-1 items-center justify-center font-mono text-xs text-slate-400">
                  Reading {activeIdeFilePath} from {rootDisplayName}/…
                </div>
              ) : (
                <div className="min-h-0 flex-1 overflow-hidden">
                  <YamlCodeEditor
                    ariaLabel="IDE project file editor"
                    theme={editorTheme}
                    language={activeIdeFilePath?.endsWith(".py") ? "python" : "yaml"}
                    value={effectiveIdeFileDraft}
                    onChange={(next) => {
                      if (!activeIdeFilePath) return;
                      setIdeDraftState({
                        path: activeIdeFilePath,
                        value: next,
                        dirty: true,
                      });
                    }}
                    onSave={() => {
                      void handleSaveIdeFileDraft();
                    }}
                    highlightedLines={matchedLines}
                  />
                </div>
              )}
              {isRouteFileActive && !routeValidation.ok && (
                <div
                  role="alert"
                  className="shrink-0 border-t border-rose-200 bg-rose-50 px-4 py-2 font-mono text-[10.5px] text-rose-700"
                >
                  {routeValidation.error}
                </div>
              )}
              {ideFileMessage && (
                <div className="shrink-0 border-t border-[#e2e5e9] bg-[#fafafa] px-4 py-2 font-mono text-[10.5px] text-slate-600">
                  {ideFileMessage}
                </div>
              )}
            </div>
          )}

          {!isIdeFileActive && activeFile === "robot_v2" && (
            <YamlCodeEditor
              theme={editorTheme}
              language="yaml"
              value={robotYaml}
              onChange={onYamlChange}
              onSave={() => {
                void handleSaveRobotDraft();
              }}
              highlightedLines={matchedLines}
              errorLines={errorLines}
            />
          )}

          {!isIdeFileActive && activeFile === "environment_yaml" && isEnvEditable && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 overflow-hidden">
                <YamlCodeEditor
                  ariaLabel="environment.yaml editor"
                  theme={editorTheme}
                  language="yaml"
                  value={envDraft}
                  onChange={(next) => {
                    setEnvDraft(next);
                    setEnvDirty(true);
                  }}
                  onSave={handleApplyEnvDraft}
                  highlightedLines={matchedLines}
                />
              </div>
              {!envValidation.ok && (
                <div
                  role="alert"
                  className="shrink-0 border-t border-rose-200 bg-rose-50 px-4 py-2 font-mono text-[10.5px] text-rose-700"
                >
                  {envValidation.error}
                </div>
              )}
            </div>
          )}

          {!isIdeFileActive && activeFile === "poses_yaml" && isPosesEditable && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 overflow-hidden">
                <YamlCodeEditor
                  ariaLabel="poses.yaml editor"
                  theme={editorTheme}
                  language="yaml"
                  value={posesDraft}
                  onChange={(next) => {
                    setPosesDraft(next);
                    setPosesDirty(true);
                  }}
                  onSave={handleApplyPosesDraft}
                  highlightedLines={matchedLines}
                />
              </div>
              {posesError && (
                <div
                  role="alert"
                  className="shrink-0 border-t border-rose-200 bg-rose-50 px-4 py-2 font-mono text-[10.5px] text-rose-700"
                >
                  {posesError}
                </div>
              )}
            </div>
          )}

          {!isIdeFileActive && activeFile === "diff" && (
            <DiffPanel
              savedYaml={savedRobotYaml}
              workingYaml={robotYaml}
              onDiscardChanges={onRevertYaml}
            />
          )}

          {!isIdeFileActive &&
            activeFile !== "robot_v2" &&
            activeFile !== "diff" &&
            !(activeFile === "environment_yaml" && isEnvEditable) &&
            !(activeFile === "poses_yaml" && isPosesEditable) && (
              <div
                aria-label="Machine configuration code preview"
                className="min-h-0 flex-1 overflow-hidden"
              >
                <HighlightedCodeView
                  value={activeContent}
                  language={meta.editorLanguage}
                  theme={editorTheme}
                  highlightedLines={matchedLines}
                />
              </div>
            )}
        </div>

        {/* Companion Split Pane: Live Preview or Interactive Code Guide */}
        {showRightPane && (
          <aside
            aria-label={rightPane === "preview" ? "Live configuration preview" : "HIYELX code guide"}
            className="hidden w-[360px] shrink-0 flex-col overflow-y-auto border-l border-[#e2e5e9] bg-[#f4f5f6] p-3.5 xl:flex xl:w-[400px]"
          >
            {rightPane === "preview" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    {activeFile === "environment_yaml"
                      ? "Live Scene Preview"
                      : "Live 3D Robot Preview"}
                  </span>
                  {onOpenOperate && (
                    <button
                      type="button"
                      onClick={onOpenOperate}
                      className={studioButtonClass("ghost", "xs")}
                    >
                      Open Operate
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {activeFile === "environment_yaml" ? (
                  previewScene ? (
                    <div className={studioCardClass(false, "overflow-hidden")}>
                      <EnvironmentTemplatePreview
                        scene={previewScene}
                        label="Code editor live environment preview"
                        className="h-52 w-full"
                      />
                      <div className="grid grid-cols-4 gap-1 border-t border-[#eceef1] bg-[#fafafa] px-2.5 py-2 text-center font-mono text-[10px]">
                        <div>
                          <span className="block font-semibold text-[#111317]">
                            {getSceneZones(previewScene).length}
                          </span>
                          <span className="text-[8.5px] text-slate-400 uppercase">Zones</span>
                        </div>
                        <div>
                          <span className="block font-semibold text-[#111317]">
                            {previewScene.workpieces.length}
                          </span>
                          <span className="text-[8.5px] text-slate-400 uppercase">Objects</span>
                        </div>
                        <div>
                          <span className="block font-semibold text-[#111317]">
                            {previewScene.conveyors.length}
                          </span>
                          <span className="text-[8.5px] text-slate-400 uppercase">Conv.</span>
                        </div>
                        <div>
                          <span className="block font-semibold text-[#111317]">
                            {previewScene.obstacles.length}
                          </span>
                          <span className="text-[8.5px] text-slate-400 uppercase">Obst.</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className={studioCardClass(false, "p-5 text-center text-[11px] text-slate-500")}>
                      No active environment loaded.
                    </div>
                  )
                ) : robotPreview?.ok ? (
                  <div className={studioCardClass(false, "overflow-hidden")}>
                    <div className="h-64 w-full">
                      <WebGLRobotStage
                        ariaLabel={`${robotPreview.designName} code studio 3D preview`}
                        theme="light"
                        compact
                        chain={robotPreview.chain}
                        maxReachM={robotPreview.maxReachM}
                        activeJoints={robotPreview.baseJoints}
                        companionLimbs={robotPreview.companionLimbs}
                        frameTree={robotPreview.frameTree}
                        gripperApertureM={0.04}
                        cameraPreset="iso"
                        showDome={false}
                        showTrail={false}
                        showObstacles={false}
                        showWorldAxes={false}
                        autoRotate
                        autoRotateSpeed={0.85}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[10px] text-slate-600">
                      <span className="truncate font-semibold text-[#111317]">
                        {robotPreview.designName}
                      </span>
                      <span>
                        {robotPreview.dofCount}-DOF · {robotPreview.componentCount} nodes
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className={studioCardClass(false, "space-y-2 p-5 text-center")}>
                    <Box className="mx-auto h-5 w-5 text-slate-400" aria-hidden="true" />
                    <p className="text-xs font-semibold text-[#111317]">
                      {robotPreview?.error
                        ? "Waiting for valid robot.yaml"
                        : "No 3D robot bound yet"}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {robotPreview?.error ??
                        "Set robot.design_ref or author a custom URDF to preview your robot here."}
                    </p>
                  </div>
                )}

                {onOpenCustomRobotUrdf && (
                  <button
                    type="button"
                    onClick={onOpenCustomRobotUrdf}
                    className={studioButtonClass("secondary", "sm", "w-full justify-center")}
                  >
                    <Wrench className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    Author / Import Custom URDF
                  </button>
                )}

                <div className={studioCardClass(false, "p-3 text-[11px] leading-relaxed text-slate-600")}>
                  <p className="font-semibold text-[#111317]">Developer Workflow</p>
                  <p className="mt-1">
                    Define physical geometry in <span className="font-mono text-[#111317]">URDF</span>,
                    bind actuators in <span className="font-mono text-[#111317]">robot.yaml</span>,
                    shape the cell in <span className="font-mono text-[#111317]">environment.yaml</span>,
                    then drive it from your IDE via <span className="font-mono text-[#111317]">Connect</span>.
                  </p>
                </div>
              </div>
            )}

            {rightPane === "guide" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    Interactive Code Guide
                  </span>
                  <a
                    href={STUDIO_DOCS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-[#2563eb] hover:underline"
                  >
                    Full Docs
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </a>
                </div>

                <div className="overflow-x-auto pb-0.5">
                  <StudioTabBar<GuideTopic>
                    ariaLabel="Code guide topic"
                    size="xs"
                    activeId={guideTopic}
                    onChange={setGuideTopic}
                    tabs={[
                      { id: "robot_yaml", label: "robot.yaml" },
                      { id: "urdf", label: "URDF" },
                      { id: "environment", label: "Scene" },
                      { id: "python", label: "Python" },
                    ]}
                  />
                </div>

                <div className="space-y-2.5">
                  {CODE_GUIDE_LESSONS[guideTopic].map((lesson) => (
                    <article key={lesson.id} className={studioCardClass(false, "overflow-hidden")}>
                      <div className="flex items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                        <h4 className="text-[11px] font-semibold text-[#111317]">{lesson.title}</h4>
                        <button
                          type="button"
                          onClick={() => onCopy(`guide-${lesson.id}`, lesson.code)}
                          className={studioButtonClass("ghost", "xs", "px-1.5 py-0.5")}
                        >
                          {copiedKey === `guide-${lesson.id}` ? (
                            <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3 w-3" aria-hidden="true" />
                          )}
                          Copy
                        </button>
                      </div>
                      <pre className="overflow-x-auto border-b border-[#eceef1] bg-white px-3 py-2 font-mono text-[10.5px] leading-4.5 text-[#111317]">
                        {lesson.code}
                      </pre>
                      <p className="bg-[#fafafa] px-3 py-2 text-[10.5px] leading-relaxed text-slate-600">
                        {lesson.effect}
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Slim Light IDE Status Bar */}
      <div
        aria-label="Code editor status bar"
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#e2e5e9] bg-[#fafafa] px-4 py-1.5 font-mono text-[10.5px] text-slate-500"
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-[#111317]">{activeLanguageLabel}</span>
          <span>UTF-8</span>
          {activeFile !== "diff" && <span>{lines.length} lines</span>}
          <span className="hidden text-slate-400 sm:inline">⌘S / Ctrl+S to save</span>
          {saveFeedback && (
            <span
              role="status"
              aria-label="Code editor save feedback"
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                saveFeedback.tone === "success"
                  ? "bg-emerald-50 text-emerald-700"
                  : saveFeedback.tone === "error"
                    ? "bg-rose-50 text-rose-700"
                    : "bg-blue-50 text-[#1d4ed8]"
              }`}
            >
              {saveFeedback.text}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span
            className={
              schemaValid && dagValid ? "font-medium text-emerald-700" : "font-semibold text-rose-700"
            }
          >
            {schemaValid && dagValid
              ? "Schema: Valid"
              : diagnosticCount > 0
                ? `Schema: ${diagnosticCount} errors`
                : "Schema: DAG Cycle"}
          </span>
          <a
            href={STUDIO_DOCS_URL}
            target="_blank"
            rel="noreferrer"
            className="hidden text-slate-500 hover:text-[#111317] sm:inline"
          >
            hiyelx.com/documents ↗
          </a>
        </div>
      </div>
    </div>
  );
}
