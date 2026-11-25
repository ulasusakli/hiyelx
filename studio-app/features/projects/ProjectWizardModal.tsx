import { useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Cpu, Sparkles, X } from "lucide-react";
import {
  V1_PHYSICS_ENGINES,
  V1_TEMPLATE_CATALOG,
  slugifyProjectId,
  type V1PhysicsEngine,
  type V1RobotTemplate,
} from "@hiyelx/project-engine";

export interface ProjectWizardSelection {
  readonly template: V1RobotTemplate;
  readonly projectName: string;
  readonly projectId: string;
  readonly physicsEngine: V1PhysicsEngine;
}

const PHYSICS_DESCRIPTIONS: Record<V1PhysicsEngine, { readonly label: string; readonly detail: string }> = {
  kinematic: {
    label: "Fast Kinematic (Default)",
    detail: "Zero extra dependencies · deterministic 50 Hz kinematics & limit checks.",
  },
  mujoco: {
    label: "MuJoCo Full Physics",
    detail: "Contact dynamics & torque saturation via optional hiyelx[mujoco] adapter.",
  },
  pybullet: {
    label: "PyBullet Physics",
    detail: "Rigid-body URDF simulation via optional hiyelx[pybullet] adapter.",
  },
};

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
  const [physicsEngine, setPhysicsEngine] = useState<V1PhysicsEngine>("kinematic");

  if (!open) return null;

  const selectedTemplate =
    V1_TEMPLATE_CATALOG.find((item) => item.id === template) ?? V1_TEMPLATE_CATALOG[0]!;
  const projectId = slugifyProjectId(projectName);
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
    });
    setStep(1);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New Project Wizard"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
    >
      <div className="flex w-full max-w-2xl flex-col rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-100">
              HIYELX v1.0 Project Creation Wizard
            </h2>
            <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
              Step {step} / 3
            </span>
          </div>
          <button
            type="button"
            aria-label="Close Project Wizard"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            onClick={handleResetAndClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex border-b border-slate-800 bg-slate-950/60 px-5 py-2 text-xs">
          {[
            { num: 1 as const, title: "1. Robot Template" },
            { num: 2 as const, title: "2. Identity & Physics" },
            { num: 3 as const, title: "3. Review & Generate" },
          ].map((tab) => (
            <div
              key={tab.num}
              className={`mr-6 font-medium ${
                step === tab.num
                  ? "text-cyan-300"
                  : step > tab.num
                    ? "text-emerald-400"
                    : "text-slate-500"
              }`}
            >
              {tab.title}
            </div>
          ))}
        </div>

        <div className="p-5">
          {step === 1 && (
            <div className="space-y-3">
              <p className="text-xs text-slate-400">
                Choose a simulation-first starter topology. All templates generate a validated{" "}
                <code className="text-cyan-300">hiyelx.yaml</code> (<code className="text-cyan-300">backend: sim</code>) with explicit actuator/sensor limits.
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {V1_TEMPLATE_CATALOG.map((item) => {
                  const active = item.id === template;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      className={`rounded-lg border p-3 text-left transition ${
                        active
                          ? "border-cyan-400 bg-cyan-950/30"
                          : "border-slate-800 bg-slate-950/70 hover:border-slate-600"
                      }`}
                      onClick={() => setTemplate(item.id)}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-100">{item.label}</span>
                        <span className="font-mono text-[11px] text-cyan-400">{item.id}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">{item.summary}</p>
                      <p className="mt-2 font-mono text-[11px] text-slate-500">
                        {item.componentSummary}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="wizard-project-name"
                  className="mb-1 block text-xs font-semibold text-slate-300"
                >
                  Project Name
                </label>
                <input
                  id="wizard-project-name"
                  type="text"
                  value={projectName}
                  onChange={(event) => setProjectName(event.target.value)}
                  placeholder="e.g. Lab 4-DOF Arm"
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
                <p className="mt-1 font-mono text-xs text-slate-400">
                  Slug ID: <span className="text-cyan-300">{projectId}</span> · Backend:{" "}
                  <span className="text-emerald-400">sim</span> (v1.0 Simulation-First)
                </p>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-slate-300">Physics Engine Mode</p>
                <div className="space-y-2">
                  {V1_PHYSICS_ENGINES.map((engine) => {
                    const meta = PHYSICS_DESCRIPTIONS[engine];
                    const active = physicsEngine === engine;
                    return (
                      <button
                        key={engine}
                        type="button"
                        aria-pressed={active}
                        className={`flex w-full items-start justify-between rounded-lg border p-3 text-left ${
                          active
                            ? "border-cyan-400 bg-cyan-950/30"
                            : "border-slate-800 bg-slate-950/70 hover:border-slate-600"
                        }`}
                        onClick={() => setPhysicsEngine(engine)}
                      >
                        <div>
                          <div className="text-xs font-semibold text-slate-100">{meta.label}</div>
                          <div className="mt-0.5 text-xs text-slate-400">{meta.detail}</div>
                        </div>
                        <span className="font-mono text-[11px] text-cyan-400">{engine}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
                <div className="mb-2 flex items-center gap-2 font-semibold text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Ready to generate simulation workspace
                </div>
                <dl className="grid grid-cols-2 gap-y-2 font-mono text-slate-300">
                  <dt className="text-slate-500">Project</dt>
                  <dd>
                    {projectName.trim()} ({projectId})
                  </dd>
                  <dt className="text-slate-500">Template</dt>
                  <dd>{selectedTemplate.id}</dd>
                  <dt className="text-slate-500">Backend</dt>
                  <dd className="text-emerald-400">sim (hardware-free)</dd>
                  <dt className="text-slate-500">Physics Engine</dt>
                  <dd className="text-cyan-300">{physicsEngine}</dd>
                  <dt className="text-slate-500">Presets</dt>
                  <dd>{selectedTemplate.componentSummary}</dd>
                </dl>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                <p className="mb-1 flex items-center gap-1.5 font-semibold text-slate-400">
                  <Cpu className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                  Equivalent CLI Command
                </p>
                <code className="block font-mono text-cyan-300">
                  hiyelx init &quot;{projectName.trim()}&quot; --template {template} --physics{" "}
                  {physicsEngine}
                </code>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            disabled={step === 1}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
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
                className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-500 disabled:opacity-40"
                onClick={() => setStep((prev) => (prev === 1 ? 2 : 3))}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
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
