import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Cpu,
  Globe,
  Shield,
  Users,
} from "lucide-react";
import { HiyelxLogoMark } from "@hiyelx/ui";
import { slugifyName, type DataRegion, type UserProfile } from "@hiyelx/workspace-engine";

export interface FirstRunOnboardingPayload {
  readonly workspaceName: string;
  readonly dataRegion: DataRegion;
  readonly locationName: string;
  readonly locationDescription: string;
  readonly machineName: string;
}

export function FirstRunOnboardingView({
  profile,
  onCompleteOnboarding,
  onSkipToLocalWorkspace,
}: {
  readonly profile: UserProfile | null;
  readonly onCompleteOnboarding: (payload: FirstRunOnboardingPayload) => void;
  readonly onSkipToLocalWorkspace: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [workspaceName, setWorkspaceName] = useState("");
  const [dataRegion, setDataRegion] = useState<DataRegion>("local-only");
  const [locationName, setLocationName] = useState("");
  const [locationDescription, setLocationDescription] = useState("");
  const [machineName, setMachineName] = useState("");

  const wsSlug = slugifyName(workspaceName || "my-robotics-org");

  function handleNext(event: React.FormEvent) {
    event.preventDefault();
    if (step === 1 && workspaceName.trim()) {
      setStep(2);
      return;
    }
    if (step === 2 && locationName.trim()) {
      setStep(3);
      return;
    }
    if (step === 3 && machineName.trim()) {
      onCompleteOnboarding({
        workspaceName: workspaceName.trim(),
        dataRegion,
        locationName: locationName.trim(),
        locationDescription: locationDescription.trim(),
        machineName: machineName.trim(),
      });
    }
  }

  const steps = [
    { num: 1 as const, label: "Workspace", icon: Building2 },
    { num: 2 as const, label: "Location (Team)", icon: Users },
    { num: 3 as const, label: "First Machine", icon: Cpu },
  ];

  return (
    <section
      aria-label="HIYELX First-Run Workspace Onboarding"
      className="flex min-h-screen flex-1 flex-col items-center justify-center bg-[#f8fafc] px-6 py-10 text-slate-900"
    >
      {/* Top Minimal Brand Header */}
      <div className="mb-8 flex items-center gap-2.5">
        <HiyelxLogoMark size={28} />
        <div>
          <p className="text-sm font-semibold tracking-tight text-slate-950">HIYELX Studio</p>
          <p className="font-mono text-[10px] text-slate-400">
            app.hiyelx.com · {profile?.email ?? "founder@hiyelx.com"}
          </p>
        </div>
      </div>

      {/* Calm Stepper */}
      <div className="mb-7 flex items-center gap-2">
        {steps.map((s, idx) => {
          const Icon = s.icon;
          const done = step > s.num;
          const current = step === s.num;
          return (
            <div key={s.num} className="flex items-center gap-2">
              <div
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                  current
                    ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                    : done
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 bg-white text-slate-400"
                }`}
              >
                {done ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {s.num}. {s.label}
                </span>
              </div>
              {idx < steps.length - 1 && <div className="h-px w-6 bg-slate-200" />}
            </div>
          );
        })}
      </div>

      {/* Main Single-Focus Card */}
      <form
        onSubmit={handleNext}
        className="w-full max-w-[540px] overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-8 shadow-[0_20px_60px_rgba(15,23,42,0.06)]"
      >
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                Step 1 of 3 · Organization
              </p>
              <h1 className="mt-1.5 text-xl font-semibold tracking-tight text-slate-950">
                Create your first Workspace
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                A Workspace holds your Locations (Teams), Machines, Fragments, and Settings. You
                start as the single Local Owner — team invites unlock post-seed.
              </p>
            </div>

            <div>
              <label
                htmlFor="onboard-ws-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Workspace Name
              </label>
              <input
                id="onboard-ws-name"
                type="text"
                required
                autoFocus
                value={workspaceName}
                onChange={(event) => setWorkspaceName(event.target.value)}
                placeholder="e.g. Anatolia Robotics"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
              />
              <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                app.hiyelx.com/w/<span className="text-blue-600">{wsSlug}</span>
              </p>
            </div>

            <div>
              <label
                htmlFor="onboard-ws-region"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <Globe className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Data Region
              </label>
              <select
                id="onboard-ws-region"
                value={dataRegion}
                onChange={(event) => setDataRegion(event.target.value as DataRegion)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-900"
              >
                <option value="local-only">Local-Only (Air-Gapped · Default)</option>
                <option value="eu-central">EU-Central (Frankfurt)</option>
                <option value="us-east">US-East (Virginia)</option>
              </select>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div>
              <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                Step 2 of 3 · Team & Access Boundary
              </p>
              <h1 className="mt-1.5 text-xl font-semibold tracking-tight text-slate-950">
                Create your first Location (Team)
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                In HIYELX, a <strong>Location</strong> acts as a <strong>Team</strong> and access
                boundary inside <span className="font-semibold text-slate-700">{workspaceName}</span>
                . Members only access machines inside the Locations they are assigned to.
              </p>
            </div>

            <div>
              <label
                htmlFor="onboard-loc-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Location (Team) Name
              </label>
              <input
                id="onboard-loc-name"
                type="text"
                required
                autoFocus
                value={locationName}
                onChange={(event) => setLocationName(event.target.value)}
                placeholder="e.g. Assembly Robotics Team"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
              />
            </div>

            <div>
              <label
                htmlFor="onboard-loc-desc"
                className="block text-xs font-semibold text-slate-700"
              >
                Team Scope (Optional)
              </label>
              <input
                id="onboard-loc-desc"
                type="text"
                value={locationDescription}
                onChange={(event) => setLocationDescription(event.target.value)}
                placeholder="e.g. Bursa Line-1 robotic assembly & vision cells"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white"
              />
            </div>

            <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 text-[11px] text-slate-600">
              <Shield className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
              <span>
                You can rename, edit, or delete Locations and move Machines between Locations at any
                time from the Fleet Console.
              </span>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div>
              <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                Step 3 of 3 · Bespoke Machine
              </p>
              <h1 className="mt-1.5 text-xl font-semibold tracking-tight text-slate-950">
                Name your first Machine
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                No template selection needed here — every HIYELX machine is created bespoke. Inside{" "}
                <strong>Configure</strong>, you can apply a robot template, add Blocks / Assisted
                Setup / Triggers / Jobs, or write YAML/JSON directly.
              </p>
            </div>

            {/* Confirmed Organization & Location Context */}
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 text-xs">
              <div>
                <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                  Workspace (Org)
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">{workspaceName}</p>
              </div>
              <div>
                <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                  Location (Team)
                </p>
                <p className="mt-0.5 font-semibold text-blue-700">{locationName}</p>
              </div>
            </div>

            <div>
              <label
                htmlFor="onboard-machine-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Machine Name
              </label>
              <input
                id="onboard-machine-name"
                type="text"
                required
                autoFocus
                value={machineName}
                onChange={(event) => setMachineName(event.target.value)}
                placeholder="e.g. Discobolus Cell 01"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
              />
              <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                Machine ID: <span className="text-slate-700">{slugifyName(machineName || "apex-cell-01")}</span>
              </p>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-7 flex items-center justify-between border-t border-slate-100 pt-5">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((prev) => (prev === 3 ? 2 : 1))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onSkipToLocalWorkspace}
              className="text-xs font-medium text-slate-500 transition hover:text-blue-600"
            >
              Use Sample Local Workspace →
            </button>
          )}

          <button
            type="submit"
            disabled={
              (step === 1 && !workspaceName.trim()) ||
              (step === 2 && !locationName.trim()) ||
              (step === 3 && !machineName.trim())
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-600 disabled:bg-slate-200 disabled:text-slate-400"
          >
            {step === 3 ? "Create Machine & Configure" : "Continue"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}
