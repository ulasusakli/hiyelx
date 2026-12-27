import { ArrowLeft, FileText, Lock, ShieldCheck } from "lucide-react";
import { HiyelxLogoMark } from "@hiyelx/ui";
import type { LegalDocKind } from "../routing/studioRouter.ts";

interface LegalSection {
  readonly heading: string;
  readonly body: string;
}

const LEGAL_DOCS: Readonly<
  Record<
    LegalDocKind,
    {
      readonly title: string;
      readonly subtitle: string;
      readonly updatedAt: string;
      readonly sections: readonly LegalSection[];
    }
  >
> = {
  terms: {
    title: "Terms of Use",
    subtitle: "HIYELX Studio Cloud (app.hiyelx.com) & Authentication Service (auth.hiyelx.com)",
    updatedAt: "Effective December 27, 2026",
    sections: [
      {
        heading: "1. Accounts & Unique Developer Handles",
        body: "Creating a HIYELX account assigns a globally unique @username handle tied to your developer profile. You are responsible for keeping your credentials and local machine capability tokens confidential.",
      },
      {
        heading: "2. Workspace Ownership of Machines",
        body: "Machines, configurations (robot.yaml), working environments (environment.yaml), and team access boundaries belong to their parent Workspace. Workspace Owners and Admins govern member roles and team visibility.",
      },
      {
        heading: "3. Open Community Hub Contributions",
        body: "When you publish a Machine package to HIYELX Community (@username/machine-slug), you grant other engineers the right to inspect, fork, and use the published YAML, documentation, and code under the open-source license you select (Apache-2.0, MIT, or BSD-3-Clause). Never publish secrets, API keys, or proprietary third-party firmware.",
      },
      {
        heading: "4. Local-First Runtime Autonomy",
        body: "HIYELX Runtime operates locally without requiring continuous cloud connectivity. Hosted Studio features are optional productivity and collaboration services.",
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    subtitle: "How HIYELX handles account identity, workspace metadata, and local-first telemetry",
    updatedAt: "Effective December 27, 2026",
    sections: [
      {
        heading: "1. Data We Collect on Hosted Studio",
        body: "When you sign up on auth.hiyelx.com, we store your email address, unique @username handle, display name, workspace memberships, and any robot configurations or community packages you explicitly save or publish.",
      },
      {
        heading: "2. Local-First Robotics Telemetry Stays Local",
        body: "50 Hz joint trajectories, local camera frames, history.sqlite3 logs, and physical motor bus traffic stay on your workstation or edge computer by default. Optional online heartbeats transmit only machine status, latency, and revision metadata.",
      },
      {
        heading: "3. Authentication Providers",
        body: "Google Sign-In uses OAuth 2.0 / OIDC PKCE solely to verify your email identity and create your HIYELX session. We never access your Google Drive, Gmail, or contacts.",
      },
      {
        heading: "4. Deletion & Data Export",
        body: "All HIYELX configs use open YAML and SQLite formats. You may export your robot.yaml and environment.yaml files at any time and request deletion of your hosted account.",
      },
    ],
  },
  agreement: {
    title: "End User Agreement",
    subtitle: "Engineering baseline notice & responsible robotics operation",
    updatedAt: "Effective December 27, 2026",
    sections: [
      {
        heading: "1. Engineering Baseline — Not Certified Functional Safety",
        body: "HIYELX PolicyShield, watchdogs, collision envelopes, and safe_stop() controls are best-effort engineering safeguards. HIYELX is NOT certified to IEC 61508, ISO 13849, or ISO 10218 functional safety standards.",
      },
      {
        heading: "2. Physical Hardware Responsibility",
        body: "Before energizing physical actuators, operators must maintain an independent hardware emergency stop (E-Stop), enforce physical workspace guards, and verify kinematics and limits in HIYELX Forge simulation first.",
      },
      {
        heading: "3. Community Packages & Forked Robots",
        body: "Community-published robot designs, calibration offsets, and motion routes are provided 'AS IS' by their respective authors. Always review robot.yaml joint limits and environment.yaml obstacles before running forked code on hardware.",
      },
    ],
  },
};

export function LegalDocumentView({
  doc,
  onSelectDoc,
  onBack,
}: {
  readonly doc: LegalDocKind;
  readonly onSelectDoc: (next: LegalDocKind) => void;
  readonly onBack: () => void;
}) {
  const active = LEGAL_DOCS[doc];

  return (
    <section
      aria-label={`HIYELX Legal — ${active.title}`}
      className="flex min-h-screen flex-1 flex-col bg-[#f4f5f6] text-[#111317]"
    >
      <header className="flex h-14 items-center justify-between border-b border-[#e2e5e9] bg-white px-6">
        <div className="flex items-center gap-3">
          <HiyelxLogoMark size={24} />
          <span className="text-xs font-semibold tracking-[0.06em]">HIYELX</span>
          <span className="text-slate-300">/</span>
          <span className="font-mono text-[11px] text-slate-500">legal/{doc}</span>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back
        </button>
      </header>

      <div className="mx-auto w-full max-w-[820px] flex-1 px-6 py-8">
        <div
          role="tablist"
          aria-label="HIYELX legal documents"
          className="mb-6 inline-flex rounded-xl border border-[#e2e5e9] bg-white p-1 text-xs font-medium"
        >
          {(
            [
              { id: "terms" as const, label: "Terms of Use", icon: FileText },
              { id: "privacy" as const, label: "Privacy Policy", icon: Lock },
              { id: "agreement" as const, label: "End User Agreement", icon: ShieldCheck },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const selected = item.id === doc;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onSelectDoc(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  selected
                    ? "bg-[#111317] text-white"
                    : "text-slate-600 hover:bg-[#f4f5f6] hover:text-[#111317]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>

        <article className="rounded-2xl border border-[#e2e5e9] bg-white p-8 shadow-2xs">
          <p className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">
            HIYELX Legal · {active.updatedAt}
          </p>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[#111317]">
            HIYELX {active.title}
          </h1>
          <p className="mt-1 text-xs text-slate-500">{active.subtitle}</p>

          <div className="mt-6 space-y-5 border-t border-[#eceef1] pt-6">
            {active.sections.map((section) => (
              <div key={section.heading}>
                <h2 className="text-sm font-semibold text-[#111317]">{section.heading}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{section.body}</p>
              </div>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}
