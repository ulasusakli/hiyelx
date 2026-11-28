import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { YamlCodeEditor } from "@hiyelx/code-editor";
import {
  BACKEND_MODES,
  BUILTIN_COMPONENT_CATALOG,
  PHYSICS_ENGINES,
  type BackendMode,
  type BuiltInModelSpec,
  type ConfigValidationDiagnostic,
  type PhysicsEngine,
  type RobotConfig,
} from "@hiyelx/config-engine";
import {
  HardwareVisual,
  MODEL_SETTING_SCHEMAS,
  StatusBadge,
  formatComponentQuickSpecs,
} from "@hiyelx/ui";

export function ConfigEditorView({
  robotYaml,
  compiledYamlV3,
  compiledJsonV3,
  parsedConfig,
  diagnostics,
  onYamlChange,
  onUpdateRobotMetadata,
  onUpdateComponentSettings,
  onToggleComponentDependency,
  onAddComponent,
  onRemoveComponent,
  onInspectInBuilder,
}: {
  readonly robotYaml: string;
  readonly compiledYamlV3?: string;
  readonly compiledJsonV3?: string;
  readonly parsedConfig: RobotConfig | null;
  readonly diagnostics: readonly ConfigValidationDiagnostic[];
  readonly onYamlChange: (nextYaml: string) => void;
  readonly onUpdateRobotMetadata: (patch: {
    name?: string;
    backend?: BackendMode;
    physics_engine?: PhysicsEngine;
    tick_rate_hz?: number;
    log_level?: string;
  }) => void;
  readonly onUpdateComponentSettings: (
    componentId: string,
    settings: Record<string, unknown>,
  ) => void;
  readonly onToggleComponentDependency: (componentId: string, dependencyId: string) => void;
  readonly onAddComponent: (spec: BuiltInModelSpec) => void;
  readonly onRemoveComponent: (componentId: string) => void;
  readonly onInspectInBuilder: (componentId: string) => void;
}) {
  const [expandedCompId, setExpandedCompId] = useState<string | null>(null);
  const [quickModel, setQuickModel] = useState<string>(BUILTIN_COMPONENT_CATALOG[0]?.model ?? "sim.servo");
  const [yamlTab, setYamlTab] = useState<"v2" | "v3" | "json3">("v2");

  function handleQuickAdd() {
    const spec = BUILTIN_COMPONENT_CATALOG.find((item) => item.model === quickModel);
    if (spec) onAddComponent(spec);
  }

  return (
    <section
      aria-label="Configuration Editor"
      className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200/80 bg-[#f6f8fb] text-slate-900 lg:grid-cols-12 lg:divide-x lg:divide-y-0"
    >
      {/* Left Viam-Style Interactive Visual Form (Bidirectional with YAML) */}
      <div className="flex flex-col gap-5 overflow-y-auto p-6 lg:col-span-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-blue-600 uppercase">
              Live Inspector · Bidirectional Sync
            </p>
            <h2 className="mt-0.5 text-base font-semibold tracking-tight text-slate-900">
              RobotConfig v2
            </h2>
          </div>
          {parsedConfig !== null ? (
            <StatusBadge tone="success">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Schema valid
            </StatusBadge>
          ) : (
            <StatusBadge tone="error">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Invalid YAML ({diagnostics.length})
            </StatusBadge>
          )}
        </div>

        {parsedConfig !== null ? (
          <div className="space-y-5">
            {/* Robot Identity & Runtime Card */}
            <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
              <div>
                <label
                  htmlFor="robot-name-input"
                  className="mb-1.5 block text-xs font-medium text-slate-600"
                >
                  Robot name
                </label>
                <input
                  id="robot-name-input"
                  type="text"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
                  value={parsedConfig.robot.name}
                  onChange={(event) => onUpdateRobotMetadata({ name: event.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="robot-backend-select"
                    className="mb-1.5 block text-xs font-medium text-slate-600"
                  >
                    Backend mode
                  </label>
                  <select
                    id="robot-backend-select"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 shadow-2xs focus:border-blue-500 focus:outline-none"
                    value={parsedConfig.backend}
                    onChange={(event) =>
                      onUpdateRobotMetadata({ backend: event.target.value as BackendMode })
                    }
                  >
                    {BACKEND_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {mode}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="robot-physics-select"
                    className="mb-1.5 block text-xs font-medium text-slate-600"
                  >
                    Physics engine
                  </label>
                  <select
                    id="robot-physics-select"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 shadow-2xs focus:border-blue-500 focus:outline-none"
                    value={parsedConfig.physics_engine}
                    onChange={(event) =>
                      onUpdateRobotMetadata({
                        physics_engine: event.target.value as PhysicsEngine,
                      })
                    }
                  >
                    {PHYSICS_ENGINES.map((engine) => (
                      <option key={engine} value={engine}>
                        {engine}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="tick-rate-input"
                    className="mb-1.5 block text-xs font-medium text-slate-600"
                  >
                    Tick rate (Hz)
                  </label>
                  <input
                    id="tick-rate-input"
                    type="number"
                    min={1}
                    step={1}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 shadow-2xs transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
                    value={parsedConfig.runtime.tick_rate_hz}
                    onChange={(event) => {
                      const num = Number(event.target.value);
                      if (Number.isFinite(num) && num > 0) {
                        onUpdateRobotMetadata({ tick_rate_hz: num });
                      }
                    }}
                  />
                </div>

                <div>
                  <label
                    htmlFor="log-level-select"
                    className="mb-1.5 block text-xs font-medium text-slate-600"
                  >
                    Log level
                  </label>
                  <select
                    id="log-level-select"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 shadow-2xs transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
                    value={parsedConfig.runtime.log_level}
                    onChange={(event) => onUpdateRobotMetadata({ log_level: event.target.value })}
                  >
                    {["DEBUG", "INFO", "WARNING", "ERROR"].map((level) => (
                      <option key={level} value={level}>
                        {level}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Viam-Style Expandable Component Cards + Inline Add */}
            <div>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700">
                  Configured components ({parsedConfig.components.length})
                </p>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Quick add component model"
                    value={quickModel}
                    onChange={(e) => setQuickModel(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700"
                  >
                    {BUILTIN_COMPONENT_CATALOG.map((spec) => (
                      <option key={spec.model} value={spec.model}>
                        {spec.model}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleQuickAdd}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add
                  </button>
                </div>
              </div>

              <ul className="space-y-2.5">
                {parsedConfig.components.map((comp) => {
                  const isOpen = expandedCompId === comp.id;
                  const specs = formatComponentQuickSpecs(comp.model, comp.settings);
                  const schema = MODEL_SETTING_SCHEMAS[comp.model] ?? [];
                  return (
                    <li
                      key={comp.id}
                      className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-xs shadow-2xs"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedCompId(isOpen ? null : comp.id)}
                        className="flex w-full items-center justify-between gap-2.5 p-3.5 text-left transition hover:bg-slate-50/70"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-slate-50">
                            <HardwareVisual model={comp.model} category={comp.category} size="sm" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-mono font-semibold text-slate-900">
                                {comp.id}
                              </span>
                              <span className="rounded-full border border-blue-200/80 bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-medium text-blue-700">
                                {comp.category}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                              {comp.model}
                              {specs.length > 0 ? ` · ${specs.join(" · ")}` : ""}
                            </p>
                          </div>
                        </div>
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                        )}
                      </button>

                      {isOpen && (
                        <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 p-3.5">
                          {/* Inline settings */}
                          {schema.length > 0 && (
                            <div className="grid grid-cols-2 gap-2">
                              {schema.map((field) => {
                                const val = comp.settings[field.key];
                                return (
                                  <div key={field.key}>
                                    <label className="mb-0.5 block text-[10.5px] font-medium text-slate-500">
                                      {field.label}
                                      {field.unit ? ` (${field.unit})` : ""}
                                    </label>
                                    {field.type === "select" && field.options ? (
                                      <select
                                        value={String(val ?? field.options[0] ?? "")}
                                        onChange={(e) =>
                                          onUpdateComponentSettings(comp.id, {
                                            ...comp.settings,
                                            [field.key]: e.target.value,
                                          })
                                        }
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-900"
                                      >
                                        {field.options.map((opt) => (
                                          <option key={opt} value={opt}>
                                            {opt}
                                          </option>
                                        ))}
                                      </select>
                                    ) : field.type === "number" ? (
                                      <input
                                        type="number"
                                        step={field.step ?? 1}
                                        value={typeof val === "number" ? val : ""}
                                        onChange={(e) => {
                                          const num = Number(e.target.value);
                                          if (Number.isFinite(num)) {
                                            onUpdateComponentSettings(comp.id, {
                                              ...comp.settings,
                                              [field.key]: num,
                                            });
                                          }
                                        }}
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-900"
                                      />
                                    ) : (
                                      <input
                                        type="text"
                                        value={String(val ?? "")}
                                        onChange={(e) =>
                                          onUpdateComponentSettings(comp.id, {
                                            ...comp.settings,
                                            [field.key]: e.target.value,
                                          })
                                        }
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-900"
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Inline depends_on toggles */}
                          <div>
                            <p className="mb-1 text-[10.5px] font-medium text-slate-500">
                              depends_on
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {parsedConfig.components
                                .filter((other) => other.id !== comp.id)
                                .map((other) => {
                                  const active = comp.depends_on.includes(other.id);
                                  return (
                                    <button
                                      key={other.id}
                                      type="button"
                                      onClick={() =>
                                        onToggleComponentDependency(comp.id, other.id)
                                      }
                                      className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] transition ${
                                        active
                                          ? "border-blue-500 bg-blue-50 font-semibold text-blue-700"
                                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                      }`}
                                    >
                                      {active ? "✓ " : "+ "}
                                      {other.id}
                                    </button>
                                  );
                                })}
                            </div>
                          </div>

                          <div className="flex items-center justify-between border-t border-slate-200/70 pt-2.5">
                            <button
                              type="button"
                              onClick={() => onInspectInBuilder(comp.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700"
                            >
                              View in Robot Builder
                              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveComponent(comp.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:text-rose-700"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              Remove
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        ) : (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 shadow-2xs"
          >
            <p className="font-semibold text-rose-900">
              Visual form write-back is paused while robot.yaml has validation errors.
            </p>
            <p className="mt-1 text-rose-700">
              Fix the errors in the YAML editor on the right; your text will never be overwritten.
            </p>
            <ul className="mt-2.5 list-disc space-y-1 pl-4 font-mono text-rose-800">
              {diagnostics.map((diag, index) => (
                <li key={`${diag.path}-${index}`}>
                  {diag.path}
                  {diag.line !== null ? ` (line ${diag.line})` : ""}: {diag.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Right Raw YAML Editor with Live Visual Sync Banner */}
      <div className="flex min-h-[360px] flex-col bg-white lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/80 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-2 font-mono font-medium text-slate-700">
              <FileCode2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              {yamlTab === "v2"
                ? "robot/robot.yaml · Live Bidirectional Editor"
                : yamlTab === "v3"
                  ? "hiyelx.yaml · Schema v3 Multi-Part Fleet Preview"
                  : "hiyelx.json · Schema v3 JSON Representation"}
            </span>
            {compiledYamlV3 && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={() => setYamlTab("v2")}
                  className={`rounded-md px-2 py-0.5 transition ${
                    yamlTab === "v2" ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  v2 Edit
                </button>
                <button
                  type="button"
                  onClick={() => setYamlTab("v3")}
                  className={`rounded-md px-2 py-0.5 transition ${
                    yamlTab === "v3" ? "bg-blue-600 text-white" : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  v3 Multi-Part
                </button>
                {compiledJsonV3 && (
                  <button
                    type="button"
                    onClick={() => setYamlTab("json3")}
                    className={`rounded-md px-2 py-0.5 transition ${
                      yamlTab === "json3"
                        ? "bg-emerald-600 text-white"
                        : "text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    v3 JSON
                  </button>
                )}
              </div>
            )}
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-medium ${
              parsedConfig !== null
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-700"
            }`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            {parsedConfig !== null
              ? "Live Sync: YAML ↔ Builder & Data Flow"
              : "Sync paused until YAML is valid"}
          </span>
        </div>
        <div className="min-h-0 flex-1">
          {yamlTab === "v3" && compiledYamlV3 ? (
            <pre
              aria-label="Compiled hiyelx.yaml v3 preview"
              className="h-full overflow-auto bg-slate-950 p-4 font-mono text-[11.5px] leading-relaxed text-sky-200"
            >
              {compiledYamlV3}
            </pre>
          ) : yamlTab === "json3" && compiledJsonV3 ? (
            <pre
              aria-label="Compiled hiyelx.json v3 preview"
              className="h-full overflow-auto bg-slate-950 p-4 font-mono text-[11.5px] leading-relaxed text-emerald-200"
            >
              {compiledJsonV3}
            </pre>
          ) : (
            <YamlCodeEditor value={robotYaml} onChange={onYamlChange} />
          )}
        </div>
      </div>
    </section>
  );
}
