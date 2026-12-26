import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Box,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  GitCompare,
  Moon,
  Network,
  PanelRightClose,
  RotateCcw,
  Search,
  Sun,
  Terminal,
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
import {
  getSceneZones,
  parseEnvironmentYaml,
  syncPrimaryDropZone,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import { WebGLRobotStage } from "../simulation/WebGLRobotStage.tsx";
import { DiffPanel } from "./DiffPanel.tsx";
import { EnvironmentTemplatePreview } from "./EnvironmentTemplatePreview.tsx";
import { buildRobotPreviewFromYaml } from "./urdfPreview.ts";

export type CodeFileId =
  | "robot_v2"
  | "machine_v3_yaml"
  | "machine_v3_json"
  | "graph_yaml"
  | "environment_yaml"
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
    relativePath: "robot/robot.yaml",
    tag: "source",
    language: "YAML",
    editorLanguage: "yaml",
    editable: true,
    description:
      "Primary machine configuration synced bidirectionally with Builder, Topology, and Operate.",
  },
  machine_v3_yaml: {
    id: "machine_v3_yaml",
    filename: "hiyelx.yaml",
    relativePath: "hiyelx.yaml",
    tag: "v3",
    language: "YAML",
    editorLanguage: "yaml",
    editable: false,
    description:
      "Compiled multi-part v3 fleet manifest bundling parts, services, triggers, and jobs.",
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
    relativePath: "robot/graph.yaml",
    tag: "dag",
    language: "YAML",
    editorLanguage: "yaml",
    editable: false,
    description: "Auto-generated Builder topology nodes, depends_on edges, and data channels.",
  },
  environment_yaml: {
    id: "environment_yaml",
    filename: "environment.yaml",
    relativePath: "environment/environment.yaml",
    tag: "scene",
    language: "YAML",
    editorLanguage: "yaml",
    editable: true,
    description:
      "Editable working environment (zones, conveyors, workpieces, obstacles) synced live to Operate.",
  },
  python_sdk: {
    id: "python_sdk",
    filename: "machine_sdk.py",
    relativePath: "sdk/machine_sdk.py",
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
  savedRobotYaml,
  workingRobotYaml,
  schemaValid,
  dagValid,
  diagnostics,
  environmentEditable = true,
}: CodeSidebarProps) {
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

  const generatedIds: readonly CodeFileId[] = environmentEditable
    ? ["machine_v3_yaml", "machine_v3_json", "graph_yaml", "python_sdk"]
    : ["machine_v3_yaml", "machine_v3_json", "graph_yaml", "environment_yaml", "python_sdk"];

  function renderFileButton(id: CodeFileId, trailing: ReactNode) {
    const meta = CODE_FILE_DESCRIPTORS[id];
    const Icon = fileIcon(id);
    const active = activeFile === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => onSelectFile(id)}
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

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
      <div role="tree" aria-label="Machine file organization tree" className="space-y-4">
        <div className="flex items-center justify-between rounded-lg border border-[#e2e5e9] bg-[#fafafa] px-3 py-2 text-[#111317]">
          <span className="truncate font-mono text-[11px] font-semibold">{machineSlug}/</span>
          <span className="rounded-md border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
            local-first
          </span>
        </div>

        {/* Group 1: SOURCE (Editable) */}
        <div className="space-y-1">
          <p className="px-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
            Source · Editable
          </p>
          {renderFileButton(
            "robot_v2",
            <span className="inline-flex items-center gap-1.5">
              {diffStats.dirty && (
                <span
                  aria-label="Unsaved edits in robot.yaml"
                  title="Unsaved changes"
                  className="h-2 w-2 rounded-full bg-amber-500"
                />
              )}
              <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                edit
              </span>
            </span>,
          )}
          {environmentEditable &&
            renderFileButton(
              "environment_yaml",
              <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                edit
              </span>,
            )}
        </div>

        {/* Group 2: GENERATED ARTIFACTS (Read-Only) */}
        <div className="space-y-1">
          <p className="px-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
            Generated · Read-Only
          </p>
          <div className="space-y-0.5">
            {generatedIds.map((id) =>
              renderFileButton(
                id,
                <span className="rounded-md bg-[#f4f5f6] px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                  {CODE_FILE_DESCRIPTORS[id].tag}
                </span>,
              ),
            )}
          </div>
        </div>

        {/* Group 3: REVIEW (Diff) */}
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
  readonly robotYaml: string;
  readonly savedRobotYaml: string;
  readonly graphYaml: string;
  readonly environmentYaml: string;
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
  readonly onChangeEnvironmentScene?: (nextScene: SharedSimulationScene) => void;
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
  robotYaml,
  savedRobotYaml,
  graphYaml,
  environmentYaml,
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
  onChangeEnvironmentScene,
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

  const meta = CODE_FILE_DESCRIPTORS[activeFile];
  const isEnvEditable = activeFile === "environment_yaml" && Boolean(onChangeEnvironmentScene);
  const isDirty = activeFile === "environment_yaml" ? envDirty : robotYaml !== savedRobotYaml;

  useEffect(() => {
    if (!envDirty) setEnvDraft(environmentYaml);
  }, [environmentYaml, envDirty]);

  useEffect(() => {
    if (activeFile === "environment_yaml") setGuideTopic("environment");
    else if (activeFile === "python_sdk") setGuideTopic("python");
    else if (activeFile === "robot_v2") setGuideTopic("robot_yaml");
  }, [activeFile]);

  const envValidation = useMemo(() => parseEnvironmentYaml(envDraft), [envDraft]);

  const activeContent = useMemo(() => {
    switch (activeFile) {
      case "robot_v2":
        return robotYaml;
      case "graph_yaml":
        return graphYaml;
      case "environment_yaml":
        return isEnvEditable ? envDraft : environmentYaml;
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
    compiledJsonV3,
    compiledYamlV3,
    envDraft,
    environmentYaml,
    graphYaml,
    isEnvEditable,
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
    switch (activeFile) {
      case "machine_v3_json":
        return `${machineSlug}.hiyelx.json`;
      case "machine_v3_yaml":
        return `${machineSlug}.hiyelx.yaml`;
      case "python_sdk":
        return `${machineSlug}_sdk.py`;
      case "environment_yaml":
        return `${machineSlug}.environment.yaml`;
      case "graph_yaml":
        return `${machineSlug}.graph.yaml`;
      default:
        return `${machineSlug}.robot.yaml`;
    }
  }, [activeFile, machineSlug]);

  function handleApplyEnvDraft() {
    if (!onChangeEnvironmentScene || !envValidation.ok) return;
    onChangeEnvironmentScene(syncPrimaryDropZone(envValidation.scene));
    setEnvDirty(false);
  }

  const Icon = fileIcon(activeFile);
  const showRightPane = rightPane !== "off" && activeFile !== "diff";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white text-[#111317]">
      {/* Clean Light Studio IDE Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#e2e5e9] bg-[#fafafa] px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Icon className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" aria-hidden="true" />
            <span className="truncate font-mono text-xs font-semibold text-[#111317]">
              {machineSlug}/{meta.relativePath}
            </span>
            {activeFile === "robot_v2" || isEnvEditable ? (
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
          <p className="mt-0.5 truncate text-[11px] text-slate-500">{meta.description}</p>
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

          {activeFile === "environment_yaml" && (
            <>
              {isEnvEditable && envDirty && (
                <button
                  type="button"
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

          {activeFile === "robot_v2" && isDirty && (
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
                onClick={() => onCopy(activeFile, activeContent)}
                className={studioButtonClass("secondary", "xs")}
              >
                {copiedKey === activeFile ? (
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedKey === activeFile ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => onExport(exportFilename, activeContent)}
                className={studioButtonClass("primary", "xs")}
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
          {activeFile === "robot_v2" && (
            <YamlCodeEditor
              theme={editorTheme}
              language="yaml"
              value={robotYaml}
              onChange={onYamlChange}
              highlightedLines={matchedLines}
              errorLines={errorLines}
            />
          )}

          {activeFile === "environment_yaml" && isEnvEditable && (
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

          {activeFile === "diff" && (
            <DiffPanel
              savedYaml={savedRobotYaml}
              workingYaml={robotYaml}
              onDiscardChanges={onRevertYaml}
            />
          )}

          {activeFile !== "robot_v2" &&
            activeFile !== "diff" &&
            !(activeFile === "environment_yaml" && isEnvEditable) && (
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
        <div className="flex items-center gap-3">
          <span className="font-semibold text-[#111317]">{meta.language}</span>
          <span>UTF-8</span>
          {activeFile !== "diff" && <span>{lines.length} lines</span>}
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
