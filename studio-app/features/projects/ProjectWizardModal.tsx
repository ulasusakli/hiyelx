import { useMemo, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Code2, Cpu, Network, X } from "lucide-react";
import {
  V1_PHYSICS_ENGINES,
  V1_TEMPLATE_CATALOG,
  createV1ProjectSnapshot,
  slugifyProjectId,
  type V1PhysicsEngine,
  type V1RobotTemplate,
} from "@hiyelx/project-engine";
import { HiyelxLogoMark } from "@hiyelx/ui";

export interface ProjectWizardSelection {
  readonly template: V1RobotTemplate;
  readonly projectName: string;
  readonly projectId: string;
  readonly physicsEngine: V1PhysicsEngine;
  readonly tickRateHz: number;
  readonly description: string;
  readonly initialView?: "builder" | "config";
}

const PHYSICS_DESCRIPTIONS: Record<
  V1PhysicsEngine,
  { readonly label: string; readonly detail: string; readonly badge: string }
> = {
  kinematic: {
    label: "Fast Kinematic (Default)",
    detail: "Zero extra dependencies · deterministic 50–200 Hz kinematics & limit checks.",
    badge: "Built-in",
  },
  mujoco: {
    label: "MuJoCo Full Physics",
    detail: "Contact dynamics & torque saturation via optional hiyelx[mujoco] adapter.",
    badge: "Rigid-Body",
  },
  pybullet: {
    label: "PyBullet Physics",
    detail: "Rigid-body URDF simulation via optional hiyelx[pybullet] adapter.",
    badge: "URDF",
  },
};

function TemplateBlueprint({ template }: { readonly template: V1RobotTemplate }) {
  if (template === "diff-drive") {
    return (
      <svg width="88" height="48" viewBox="0 0 88 48" fill="none" aria-hidden="true">
        <rect x="20" y="16" width="48" height="16" rx="5" fill="#ffffff" stroke="#334155" strokeWidth="1.6" />
        <circle cx="28" cy="34" r="6" fill="#0f172a" stroke="#2563eb" strokeWidth="1.6" />
        <circle cx="60" cy="34" r="6" fill="#0f172a" stroke="#2563eb" strokeWidth="1.6" />
        <line x1="44" y1="16" x2="44" y2="8" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
        <circle cx="44" cy="7" r="2.5" fill="#2563eb" />
      </svg>
    );
  }
  if (template === "gimbal") {
    return (
      <svg width="88" height="48" viewBox="0 0 88 48" fill="none" aria-hidden="true">
        <line x1="44" y1="42" x2="44" y2="28" stroke="#334155" strokeWidth="4.5" strokeLinecap="round" />
        <path d="M29 17 A15 15 0 0 0 59 17" stroke="#475569" strokeWidth="2.2" fill="none" />
        <rect x="35" y="11" width="18" height="12" rx="3.5" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
        <circle cx="44" cy="17" r="3" fill="#0f172a" />
      </svg>
    );
  }
  if (template === "blank") {
    return (
      <svg width="88" height="48" viewBox="0 0 88 48" fill="none" aria-hidden="true">
        <rect x="18" y="8" width="52" height="32" rx="6" fill="#ffffff" stroke="#94a3b8" strokeWidth="1.4" strokeDasharray="4 3" />
        <path d="M44 18V30M38 24H50" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="88" height="48" viewBox="0 0 88 48" fill="none" aria-hidden="true">
      <line x1="28" y1="42" x2="28" y2="24" stroke="#475569" strokeWidth="4.5" strokeLinecap="round" />
      <line x1="28" y1="24" x2="50" y2="11" stroke="#0f172a" strokeWidth="3.8" strokeLinecap="round" />
      <line x1="50" y1="11" x2="68" y2="22" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
      <circle cx="28" cy="24" r="3.6" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
      <circle cx="50" cy="11" r="3.4" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
      <circle cx="68" cy="22" r="2.6" fill="#2563eb" />
    </svg>
  );
}

export function ProjectWizardModal({
  open,
  onClose,
  onCreateProject,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreateProject: (selection: ProjectWizardSelection) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [template, setTemplate] = useState<V1RobotTemplate>("4-dof-arm");
  const [projectName, setProjectName] = useState("My Simulation Robot");
  const [description, setDescription] = useState("");
  const [physicsEngine, setPhysicsEngine] = useState<V1PhysicsEngine>("kinematic");
  const [tickRateHz, setTickRateHz] = useState<number>(50);
  const [initialView, setInitialView] = useState<"builder" | "config">("builder");

  const projectId = slugifyProjectId(projectName);

  const previewSnapshot = useMemo(
    () =>
      createV1ProjectSnapshot({
        template,
        projectId,
        projectName: projectName.trim() || "My Simulation Robot",
        physicsEngine,
        tickRateHz,
        ...(description.trim().length > 0 ? { description: description.trim() } : {}),
      }),
    [template, projectId, projectName, physicsEngine, tickRateHz, description],
  );

  if (!open) return null;

  const selectedTemplate =
    V1_TEMPLATE_CATALOG.find((item) => item.id === template) ?? V1_TEMPLATE_CATALOG[0]!;
  const isNameValid = projectName.trim().length > 0;

  function handleResetAndClose() {
    setStep(1);
    onClose();
  }

  function handleSubmit() {
    if (!isNameValid) return;
    onCreateProject({
      template,
      projectName: projectName.trim(),
      projectId,
      physicsEngine,
      tickRateHz,
      description: description.trim(),
      initialView,
    });
    setStep(1);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New Project Wizard"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_72px_rgba(15,23,42,0.18)]">
        {/* HIYELX Brand Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3">
            <HiyelxLogoMark size={28} />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight text-slate-900">
                  New HIYELX Robot Project
                </h2>
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-blue-700">
                  Step {step} / 3
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Local-first deterministic robot workspace · RobotConfig v2
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Project Wizard"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            onClick={handleResetAndClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Stepper Bar */}
        <div className="flex items-center gap-6 border-b border-slate-100 bg-slate-50/80 px-6 py-2.5 text-xs">
          {[
            { num: 1 as const, title: "1. Robot Architecture" },
            { num: 2 as const, title: "2. Identity & Runtime" },
            { num: 3 as const, title: "3. Review & Launch" },
          ].map((tab) => (
            <button
              key={tab.num}
              type="button"
              disabled={tab.num === 3 && !isNameValid}
              onClick={() => setStep(tab.num)}
              className={`font-medium transition ${
                step === tab.num
                  ? "text-blue-600"
                  : step > tab.num
                    ? "text-emerald-600 hover:text-emerald-700"
                    : "text-slate-400 hover:text-slate-600"
              }`}
            >
              {tab.title}
            </button>
          ))}
        </div>

        {/* Step Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {step === 1 && (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-500">
                Select a physical robot architecture. HIYELX provisions a validated{" "}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
                  hiyelx.yaml
                </code>
                , lifecycle dependency DAG, and default control channels — fully editable in Builder
                or raw YAML.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {V1_TEMPLATE_CATALOG.map((item) => {
                  const active = item.id === template;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      className={`group flex flex-col overflow-hidden rounded-2xl border text-left transition ${
                        active
                          ? "border-blue-500 bg-blue-50/35 ring-2 ring-blue-500/15"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50"
                      }`}
                      onClick={() => setTemplate(item.id)}
                    >
                      <div
                        className="flex h-16 items-center justify-between border-b border-slate-100 px-4"
                        style={{
                          background: active
                            ? "linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%)"
                            : "linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)",
                        }}
                      >
                        <TemplateBlueprint template={item.id} />
                        <span className="rounded-full border border-slate-200/80 bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-blue-600">
                          {item.id}
                        </span>
                      </div>
                      <div className="p-3.5">
                        <div className="text-xs font-semibold text-slate-900">{item.label}</div>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
                          {item.summary}
                        </p>
                        <p className="mt-2 font-mono text-[10.5px] text-slate-400">
                          {item.componentSummary}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-8">
                  <label
                    htmlFor="wizard-project-name"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Project Name
                  </label>
                  <input
                    id="wizard-project-name"
                    type="text"
                    value={projectName}
                    onChange={(event) => setProjectName(event.target.value)}
                    placeholder="e.g. Lab 4-DOF Arm"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-2xs outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                  />
                  <p className="mt-1.5 font-mono text-[11px] text-slate-500">
                    Slug ID: <span className="text-blue-600">{projectId}</span> · Backend:{" "}
                    <span className="text-emerald-600">sim</span>
                  </p>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="wizard-tick-rate"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Control Loop Rate
                  </label>
                  <select
                    id="wizard-tick-rate"
                    value={tickRateHz}
                    onChange={(event) => setTickRateHz(Number(event.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-2xs outline-none transition focus:border-blue-500"
                  >
                    <option value={50}>50 Hz (20 ms)</option>
                    <option value={100}>100 Hz (10 ms)</option>
                    <option value={200}>200 Hz (5 ms)</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="wizard-project-desc"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  System Description (Optional)
                </label>
                <input
                  id="wizard-project-desc"
                  type="text"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="e.g. Pick-and-place bench manipulator for torque validation"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-900 shadow-2xs placeholder:text-slate-400 outline-none transition focus:border-blue-500"
                />
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-slate-700">Physics Engine Mode</p>
                <div className="space-y-2">
                  {V1_PHYSICS_ENGINES.map((engine) => {
                    const meta = PHYSICS_DESCRIPTIONS[engine];
                    const active = physicsEngine === engine;
                    return (
                      <button
                        key={engine}
                        type="button"
                        aria-pressed={active}
                        className={`flex w-full items-start justify-between rounded-xl border p-3.5 text-left transition ${
                          active
                            ? "border-blue-500 bg-blue-50/45 ring-2 ring-blue-500/15"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                        onClick={() => setPhysicsEngine(engine)}
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {meta.label}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                              {meta.badge}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">{meta.detail}</div>
                        </div>
                        <span className="font-mono text-[11px] font-medium text-blue-600">
                          {engine}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 gap-4 text-xs lg:grid-cols-12">
              <div className="space-y-3.5 lg:col-span-6">
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                  <div className="mb-3 flex items-center gap-2 font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Ready to provision HIYELX workspace
                  </div>
                  <dl className="grid grid-cols-2 gap-y-2 font-mono text-slate-700">
                    <dt className="text-slate-400">Project</dt>
                    <dd className="font-medium text-slate-900">
                      {projectName.trim()} ({projectId})
                    </dd>
                    <dt className="text-slate-400">Template</dt>
                    <dd>{selectedTemplate.id}</dd>
                    <dt className="text-slate-400">Backend</dt>
                    <dd className="text-emerald-700">sim (hardware-free)</dd>
                    <dt className="text-slate-400">Physics</dt>
                    <dd className="text-blue-600">{physicsEngine}</dd>
                    <dt className="text-slate-400">Control Rate</dt>
                    <dd>{tickRateHz} Hz</dd>
                    <dt className="text-slate-400">Presets</dt>
                    <dd>{selectedTemplate.componentSummary}</dd>
                  </dl>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <p className="mb-1.5 flex items-center gap-1.5 font-medium text-slate-600">
                    <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    Equivalent CLI Command
                  </p>
                  <code className="block rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-800">
                    hiyelx init &quot;{projectName.trim()}&quot; --template {template} --physics{" "}
                    {physicsEngine}
                  </code>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <p className="mb-2 font-medium text-slate-600">Open Workspace In</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setInitialView("builder")}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-medium transition ${
                        initialView === "builder"
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <Network className="h-3.5 w-3.5" aria-hidden="true" />
                      Robot Builder
                    </button>
                    <button
                      type="button"
                      onClick={() => setInitialView("config")}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-medium transition ${
                        initialView === "config"
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Config &amp; YAML
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 lg:col-span-6">
                <p className="mb-2 font-mono text-[11px] font-semibold text-slate-600">
                  Generated hiyelx.yaml Preview
                </p>
                <pre className="max-h-64 flex-1 overflow-auto rounded-lg border border-slate-200/80 bg-white p-3 font-mono text-[10.5px] leading-5 text-slate-700">
                  {previewSnapshot.robotYaml}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">
          <button
            type="button"
            disabled={step === 1}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
            onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back
          </button>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                disabled={step === 2 && !isNameValid}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-40"
                onClick={() => setStep((prev) => (prev === 1 ? 2 : 3))}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
                onClick={handleSubmit}
              >
                Create Project
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
