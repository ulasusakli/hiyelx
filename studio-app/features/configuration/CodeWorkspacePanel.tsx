import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Box,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileCode2,
  GitCompare,
  Network,
  RotateCcw,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { YamlCodeEditor } from "@hiyelx/code-editor";
import { computeLineDiff, type ConfigValidationDiagnostic } from "@hiyelx/config-engine";
import { DiffPanel } from "./DiffPanel.tsx";

export type CodeFileId =
  | "robot_v2"
  | "machine_v3_yaml"
  | "machine_v3_json"
  | "graph_yaml"
  | "environment_yaml"
  | "python_sdk"
  | "diff";

interface CodeFileDescriptor {
  readonly id: CodeFileId;
  readonly filename: string;
  readonly relativePath: string;
  readonly tag: string;
  readonly language: "YAML" | "JSON" | "Python" | "Diff";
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
    editable: true,
    description:
      "Primary editable source synced bidirectionally with Builder, Motion Lab, and 3D Simulation.",
  },
  machine_v3_yaml: {
    id: "machine_v3_yaml",
    filename: "hiyelx.yaml",
    relativePath: "hiyelx.yaml",
    tag: "v3",
    language: "YAML",
    editable: false,
    description:
      "Compiled multi-part v3 fleet manifest bundling parts, services, triggers, and scheduled jobs.",
  },
  machine_v3_json: {
    id: "machine_v3_json",
    filename: "hiyelx.json",
    relativePath: "hiyelx.json",
    tag: "json",
    language: "JSON",
    editable: false,
    description: "Exact JSON representation of hiyelx.yaml v3 for CI pipelines and APIs.",
  },
  graph_yaml: {
    id: "graph_yaml",
    filename: "graph.yaml",
    relativePath: "robot/graph.yaml",
    tag: "dag",
    language: "YAML",
    editable: false,
    description: "Auto-generated Builder topology nodes, depends_on edges, and data channels.",
  },
  environment_yaml: {
    id: "environment_yaml",
    filename: "environment.yaml",
    relativePath: "environment/environment.yaml",
    tag: "cell",
    language: "YAML",
    editable: false,
    description:
      "Working environment layout (conveyors, products, obstacles, drop zone) authored in Builder.",
  },
  python_sdk: {
    id: "python_sdk",
    filename: "machine_sdk.py",
    relativePath: "sdk/machine_sdk.py",
    tag: "py",
    language: "Python",
    editable: false,
    description:
      "Read-only local-first Python SDK snippet (from hiyelx import Machine) ready for VS Code, Cursor, or terminal.",
  },
  diff: {
    id: "diff",
    filename: "diff.patch",
    relativePath: ".hiyelx/diff.patch",
    tag: "diff",
    language: "Diff",
    editable: false,
    description: "Line-by-line audit comparing last saved disk state against current working edits.",
  },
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

  const generatedIds: readonly CodeFileId[] = [
    "machine_v3_yaml",
    "machine_v3_json",
    "graph_yaml",
    "environment_yaml",
    "python_sdk",
  ];

  function renderFileButton(id: CodeFileId, trailing: React.ReactNode) {
    const meta = CODE_FILE_DESCRIPTORS[id];
    const Icon = fileIcon(id);
    const active = activeFile === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => onSelectFile(id)}
        className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
          active
            ? "bg-blue-50 font-semibold text-blue-800 ring-1 ring-blue-200"
            : "text-slate-700 hover:bg-slate-100"
        }`}
      >
        <span className="inline-flex min-w-0 items-center gap-2 font-mono text-[11px]">
          <Icon
            className={`h-3.5 w-3.5 shrink-0 ${active ? "text-blue-600" : "text-slate-400"}`}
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
        {/* Compact Repo Slug Pill */}
        <div className="flex items-center justify-between rounded-xl bg-slate-900 px-3 py-2 text-white">
          <span className="truncate font-mono text-[11px] font-semibold">{machineSlug}/</span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] text-slate-300">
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
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                edit
              </span>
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
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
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
                <span className="rounded bg-emerald-50 px-1 py-0.5 text-emerald-700">
                  +{diffStats.added}
                </span>
                <span className="rounded bg-rose-50 px-1 py-0.5 text-rose-700">
                  -{diffStats.removed}
                </span>
              </span>
            ) : (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                clean
              </span>
            ),
          )}
        </div>
      </div>

      {/* Fail-Closed Validation Status Card */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-semibold text-slate-500 uppercase">
            Schema Validator
          </span>
          {schemaValid && dagValid ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-800">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Valid
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-rose-800">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {diagnostics.length > 0 ? `${diagnostics.length} errors` : "DAG Cycle"}
            </span>
          )}
        </div>

        {diagnostics.length > 0 ? (
          <ul role="alert" className="mt-2.5 space-y-1.5">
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
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Accepts both <span className="font-mono">schema_version: &quot;2&quot;</span> and{" "}
            <span className="font-mono">&quot;3&quot;</span>. Save updates Motion &amp; Simulation
            immediately.
          </p>
        )}
      </div>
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
  readonly compiledYamlV3: string;
  readonly compiledJsonV3: string;
  readonly pythonSdkCode: string;
  readonly schemaValid: boolean;
  readonly dagValid: boolean;
  readonly diagnosticCount: number;
  readonly onYamlChange: (nextYaml: string) => void;
  readonly onRevertYaml: () => void;
  readonly onCopy: (key: string, text: string) => void;
  readonly copiedKey: string | null;
  readonly onExport: (filename: string, content: string) => void;
  readonly onOpenEnvironmentInBuilder: () => void;
}

export function CodeEditorStage({
  machineSlug,
  activeFile,
  robotYaml,
  savedRobotYaml,
  graphYaml,
  environmentYaml,
  compiledYamlV3,
  compiledJsonV3,
  pythonSdkCode,
  schemaValid,
  dagValid,
  diagnosticCount,
  onYamlChange,
  onRevertYaml,
  onCopy,
  copiedKey,
  onExport,
  onOpenEnvironmentInBuilder,
}: CodeEditorStageProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const meta = CODE_FILE_DESCRIPTORS[activeFile];
  const isDirty = robotYaml !== savedRobotYaml;

  const activeContent = useMemo(() => {
    switch (activeFile) {
      case "robot_v2":
        return robotYaml;
      case "graph_yaml":
        return graphYaml;
      case "environment_yaml":
        return environmentYaml;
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
    environmentYaml,
    graphYaml,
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

  const Icon = fileIcon(activeFile);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0d1117] text-slate-100">
      {/* Unified Dark IDE File Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800 bg-[#161b22] px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Icon className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
            <span className="truncate font-mono text-xs font-semibold text-slate-100">
              {machineSlug}/{meta.relativePath}
            </span>
            {meta.editable ? (
              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                Editable Source
              </span>
            ) : activeFile === "diff" ? (
              <span className="rounded-md bg-blue-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-300">
                Unified Diff
              </span>
            ) : (
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-300">
                Auto-generated · Read-only
              </span>
            )}
            {activeFile === "robot_v2" && isDirty && (
              <span className="rounded-md bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                Unsaved
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-400">{meta.description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Compact Inline Find */}
          {activeFile !== "diff" && (
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#0d1117] px-2 py-1">
              <Search className="h-3 w-3 shrink-0 text-slate-500" aria-hidden="true" />
              <input
                type="text"
                aria-label="Search in code file"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Find in file…"
                className="w-28 bg-transparent font-mono text-[11px] text-slate-100 placeholder:text-slate-500 outline-none sm:w-36"
              />
              {normalizedQuery.length > 0 && (
                <>
                  <span className="font-mono text-[10px] text-amber-300">
                    {matchedLines.size} {matchedLines.size === 1 ? "match" : "matches"}
                  </span>
                  <button
                    type="button"
                    aria-label="Clear code search"
                    onClick={() => setSearchQuery("")}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}

          {/* Contextual Edit Scene shortcut for environment.yaml */}
          {activeFile === "environment_yaml" && (
            <button
              type="button"
              onClick={onOpenEnvironmentInBuilder}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/15 px-2.5 py-1 text-[11px] font-semibold text-blue-300 transition hover:bg-blue-500/25"
            >
              Edit Scene
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}

          {/* Revert to Saved for dirty robot.yaml */}
          {activeFile === "robot_v2" && isDirty && (
            <button
              type="button"
              onClick={onRevertYaml}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-rose-500/60 hover:bg-rose-950/60 hover:text-rose-200"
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
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700"
              >
                {copiedKey === activeFile ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedKey === activeFile ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => onExport(exportFilename, activeContent)}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-500"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export
              </button>
            </>
          )}
        </div>
      </div>

      {/* Unified Dark IDE Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {activeFile === "robot_v2" && (
          <YamlCodeEditor
            theme="dark"
            value={robotYaml}
            onChange={onYamlChange}
            highlightedLines={matchedLines}
          />
        )}

        {activeFile === "diff" && (
          <DiffPanel
            savedYaml={savedRobotYaml}
            workingYaml={robotYaml}
            onDiscardChanges={onRevertYaml}
          />
        )}

        {activeFile !== "robot_v2" && activeFile !== "diff" && (
          <div
            aria-label="Machine configuration code preview"
            className="min-h-0 flex-1 overflow-auto bg-[#0d1117] py-3 font-mono text-[12.5px] leading-6 text-emerald-200"
          >
            {lines.map((lineText, idx) => {
              const lineNumber = idx + 1;
              const isMatch = matchedLines.has(lineNumber);
              return (
                <div
                  key={lineNumber}
                  className={`flex px-4 ${isMatch ? "bg-amber-400/15 text-amber-100" : ""}`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-10 shrink-0 select-none pr-4 text-right text-xs ${
                      isMatch ? "font-semibold text-amber-300" : "text-slate-600"
                    }`}
                  >
                    {lineNumber}
                  </span>
                  <span className="whitespace-pre">{lineText || " "}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* VS Code-style Slim IDE Status Bar */}
      <div
        aria-label="Code editor status bar"
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#161b22] px-4 py-1.5 font-mono text-[10.5px] text-slate-400"
      >
        <div className="flex items-center gap-3">
          <span className="font-semibold text-slate-200">{meta.language}</span>
          <span>UTF-8</span>
          {activeFile !== "diff" && <span>{lines.length} lines</span>}
        </div>
        <div className="flex items-center gap-3">
          <span
            className={
              schemaValid && dagValid ? "text-emerald-400" : "font-semibold text-rose-400"
            }
          >
            {schemaValid && dagValid
              ? "Schema: Valid"
              : diagnosticCount > 0
                ? `Schema: ${diagnosticCount} errors`
                : "Schema: DAG Cycle"}
          </span>
          <span className="hidden text-slate-500 sm:inline">Synced with Builder</span>
        </div>
      </div>
    </div>
  );
}
