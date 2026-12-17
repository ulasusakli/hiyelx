import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  Cpu,
  KeyRound,
  LogOut,
  Shield,
  Sliders,
  User,
} from "lucide-react";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import {
  computeInitials,
  type AuthSession,
  type StudioRuntimeEnv,
  type UserProfile,
} from "@hiyelx/workspace-engine";

export type AccountSettingsTab = "profile" | "authentication" | "preferences";

const ENGINE_OPTIONS: readonly {
  readonly id: PhysicsEngine;
  readonly name: string;
  readonly spec: string;
  readonly description: string;
}[] = [
  {
    id: "kinematic",
    name: "HIYELX Pulse",
    spec: "50 HZ · KINEMATIC",
    description: "Deterministic real-time kinematic twin for instant 3D motion planning and SDK control.",
  },
  {
    id: "mujoco",
    name: "HIYELX Forge",
    spec: "500 HZ · RIGID-BODY",
    description: "High-frequency dynamics engine with gravity, joint torque limits, and contact verification.",
  },
];

const MOTION_PROFILE_OPTIONS: readonly {
  readonly id: "toppra" | "s_curve" | "smooth";
  readonly label: string;
  readonly detail: string;
}[] = [
  {
    id: "toppra",
    label: "TOPP-RA Time-Optimal",
    detail: "Fastest dynamically feasible path bounded by joint velocity and acceleration limits.",
  },
  {
    id: "s_curve",
    label: "S-Curve Jerk-Limited",
    detail: "Bounded-jerk acceleration ramps for low-vibration industrial manipulators.",
  },
  {
    id: "smooth",
    label: "Minimum-Jerk Quintic",
    detail: "Continuous-jerk trajectories for delicate inspection and optical rigs.",
  },
];

export function AccountSettingsView({
  initialTab = "profile",
  profile,
  session,
  runtimeEnv,
  onUpdateProfile,
  onSignOut,
  onBackToFleet,
}: {
  readonly initialTab?: AccountSettingsTab;
  readonly profile: UserProfile | null;
  readonly session: AuthSession;
  readonly runtimeEnv: StudioRuntimeEnv;
  readonly onUpdateProfile: (next: UserProfile) => void;
  readonly onSignOut: () => void;
  readonly onBackToFleet: () => void;
}) {
  const [activeTab, setActiveTab] = useState<AccountSettingsTab>(initialTab);
  const [fullName, setFullName] = useState(profile?.fullName ?? "Local Engineer");
  const [email, setEmail] = useState(profile?.email ?? "engineer@local.hiyelx");
  const [roleTitle, setRoleTitle] = useState(profile?.roleTitle ?? "Robotics Engineer");
  const [profileSaved, setProfileSaved] = useState(false);
  const [prefsSaved, setPrefsSaved] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setEmail(profile.email);
    setRoleTitle(profile.roleTitle);
    setProfileSaved(false);
    setPrefsSaved(false);
    // Reset local draft only when switching accounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.userId]);

  if (!profile) return null;

  const selectedEngine: PhysicsEngine =
    profile.preferences.defaultPhysicsEngine === "mujoco" ? "mujoco" : "kinematic";

  function handleSaveIdentity(event: React.FormEvent) {
    event.preventDefault();
    if (!profile) return;
    const cleanName = fullName.trim() || profile.fullName;
    onUpdateProfile({
      ...profile,
      fullName: cleanName,
      email: email.trim() || profile.email,
      roleTitle: roleTitle.trim() || profile.roleTitle,
      avatarInitials: computeInitials(cleanName),
    });
    setProfileSaved(true);
  }

  function handlePreferenceChange(patch: Partial<UserProfile["preferences"]>) {
    if (!profile) return;
    onUpdateProfile({
      ...profile,
      preferences: {
        ...profile.preferences,
        ...patch,
      },
    });
    setPrefsSaved(true);
  }

  const tabs: readonly {
    readonly id: AccountSettingsTab;
    readonly label: string;
    readonly hint: string;
    readonly icon: typeof User;
  }[] = [
    {
      id: "profile",
      label: "Profile",
      hint: "Personal identity & role",
      icon: User,
    },
    {
      id: "authentication",
      label: "Authentication",
      hint: "auth.hiyelx.com & session",
      icon: Shield,
    },
    {
      id: "preferences",
      label: "Preferences",
      hint: "Default solver & motion profile",
      icon: Sliders,
    },
  ];

  const authProviderLabel =
    profile.authProvider === "google"
      ? "Google OIDC (auth.hiyelx.com)"
      : profile.authProvider === "email"
        ? "Email & Password (auth.hiyelx.com)"
        : "Local Developer Session (127.0.0.1)";

  return (
    <section
      aria-label="HIYELX Account Settings"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f4f5f6] text-[#111317]"
    >
      {/* Left Account Rail */}
      <aside className="flex w-[256px] shrink-0 flex-col border-r border-[#e2e5e9] bg-white">
        <div className="border-b border-[#eceef1] px-4 py-4">
          <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
            Account
          </p>
          <div className="mt-2.5 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#111317] font-mono text-xs font-bold text-white">
              {profile.avatarInitials}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[13px] font-semibold text-[#111317]">
                {profile.fullName}
              </h2>
              <p className="truncate font-mono text-[10.5px] text-slate-500">{profile.email}</p>
            </div>
          </div>
        </div>

        <nav
          aria-label="Account settings sections"
          role="tablist"
          className="flex-1 space-y-1 p-3"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left transition ${
                  active
                    ? "bg-[#111317] text-white"
                    : "text-slate-700 hover:bg-[#f4f5f6] hover:text-[#111317]"
                }`}
              >
                <Icon
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${active ? "text-slate-300" : "text-slate-400"}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{tab.label}</p>
                  <p
                    className={`mt-0.5 truncate text-[10.5px] ${
                      active ? "text-slate-400" : "text-slate-400"
                    }`}
                  >
                    {tab.hint}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto border-t border-[#eceef1] p-3">
          <button
            type="button"
            onClick={onBackToFleet}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            Back to Workspace
          </button>
        </div>
      </aside>

      {/* Main Account Surface */}
      <div className="min-w-0 flex-1 overflow-y-auto px-8 py-7">
        <div className="mx-auto max-w-[780px] space-y-6">
          {activeTab === "profile" && (
            <>
              <div className="border-b border-[#e2e5e9] pb-4">
                <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
                  Account · Personal Identity
                </p>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#111317]">
                  Engineer Profile
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  Personal credentials shared across all HIYELX Workspaces you belong to.
                </p>
              </div>

              <form
                onSubmit={handleSaveIdentity}
                className="space-y-4 rounded-xl border border-[#e2e5e9] bg-white p-6"
              >
                <div className="flex items-center gap-4 border-b border-[#eceef1] pb-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#111317] font-mono text-sm font-bold text-white">
                    {computeInitials(fullName || profile.fullName)}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#111317]">
                      {fullName.trim() || profile.fullName}
                    </p>
                    <p className="font-mono text-[11px] text-slate-400">
                      USER ID · {profile.userId}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="account-full-name"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Full Name
                    </label>
                    <input
                      id="account-full-name"
                      type="text"
                      value={fullName}
                      onChange={(event) => {
                        setFullName(event.target.value);
                        setProfileSaved(false);
                      }}
                      className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none transition focus:border-[#111317] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="account-email"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Email
                    </label>
                    <input
                      id="account-email"
                      type="email"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        setProfileSaved(false);
                      }}
                      className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none transition focus:border-[#111317] focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="account-role-title"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Role Title
                  </label>
                  <input
                    id="account-role-title"
                    type="text"
                    value={roleTitle}
                    onChange={(event) => {
                      setRoleTitle(event.target.value);
                      setProfileSaved(false);
                    }}
                    className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none transition focus:border-[#111317] focus:bg-white"
                  />
                </div>

                <div className="flex items-center justify-between border-t border-[#eceef1] pt-4">
                  <span className="font-mono text-[10.5px] text-slate-400">
                    WORKSPACE SETTINGS ARE MANAGED SEPARATELY
                  </span>
                  <div className="flex items-center gap-3">
                    {profileSaved && (
                      <span
                        role="status"
                        className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Profile saved
                      </span>
                    )}
                    <button
                      type="submit"
                      className="rounded-lg bg-[#111317] px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      Save Profile
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}

          {activeTab === "authentication" && (
            <>
              <div className="border-b border-[#e2e5e9] pb-4">
                <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
                  Account · Identity &amp; Access Boundary
                </p>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#111317]">
                  Authentication &amp; Session
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  Identity provider boundary between{" "}
                  <span className="font-mono text-[#111317]">auth.hiyelx.com</span> and{" "}
                  <span className="font-mono text-[#111317]">app.hiyelx.com</span>.
                </p>
              </div>

              <div className="divide-y divide-[#eceef1] rounded-xl border border-[#e2e5e9] bg-white">
                <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
                  <div>
                    <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                      Auth Provider
                    </p>
                    <p className="mt-1 text-xs font-semibold text-[#111317]">{authProviderLabel}</p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                      Identity Origin
                    </p>
                    <p className="mt-1 font-mono text-xs text-[#111317]">
                      {session.sessionOrigin ?? runtimeEnv.authOrigin}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                      Console Mode
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-emerald-700">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      {runtimeEnv.mode === "cloud" ? "APP.HIYELX.COM" : "LOCAL-FIRST (127.0.0.1)"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                  <div>
                    <h3 className="text-xs font-semibold text-[#111317]">
                      Sign Out / Switch Identity
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      End this session and authenticate with another account on{" "}
                      <span className="font-mono text-slate-700">auth.hiyelx.com</span>. Local robot
                      configurations remain untouched.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-3.5 py-2 text-xs font-semibold text-[#111317] transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign Out
                  </button>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-[#e2e5e9] bg-white px-5 py-4">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <div>
                  <h3 className="text-xs font-semibold text-[#111317]">
                    Machine Credentials (<span className="font-mono">api-key.json</span>)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Python SDK loopback credentials are scoped per provisioned machine inside each
                    machine&apos;s <span className="font-semibold text-[#111317]">Connect</span> tab.
                  </p>
                </div>
              </div>
            </>
          )}

          {activeTab === "preferences" && (
            <>
              <div className="border-b border-[#e2e5e9] pb-4">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
                      Account · Engineering Defaults
                    </p>
                    <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#111317]">
                      Runtime Preferences
                    </h1>
                    <p className="mt-1 text-xs text-slate-500">
                      Personal defaults applied when you provision new machines or launch 3D motion
                      sessions.
                    </p>
                  </div>
                  {prefsSaved && (
                    <span
                      role="status"
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Saved
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-5 rounded-xl border border-[#e2e5e9] bg-white p-6">
                <div className="space-y-2.5">
                  <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111317]">
                    <Cpu className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    Default Simulation Engine
                  </h2>
                  <div
                    role="radiogroup"
                    aria-label="Default simulation engine"
                    className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                  >
                    {ENGINE_OPTIONS.map((eng) => {
                      const checked = selectedEngine === eng.id;
                      return (
                        <button
                          key={eng.id}
                          type="button"
                          role="radio"
                          aria-checked={checked}
                          onClick={() => handlePreferenceChange({ defaultPhysicsEngine: eng.id })}
                          className={`rounded-lg border p-3.5 text-left transition ${
                            checked
                              ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                              : "border-[#e2e5e9] bg-white hover:border-slate-400"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#111317]">{eng.name}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                                checked
                                  ? "bg-[#111317] text-white"
                                  : "bg-[#f4f5f6] text-slate-500"
                              }`}
                            >
                              {eng.spec}
                            </span>
                          </div>
                          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                            {eng.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 border-t border-[#eceef1] pt-5">
                  <label
                    htmlFor="account-motion-profile"
                    className="block text-xs font-semibold text-[#111317]"
                  >
                    Default Motion Profile
                  </label>
                  <select
                    id="account-motion-profile"
                    aria-label="Default motion profile"
                    value={profile.preferences.defaultMotionProfile}
                    onChange={(event) =>
                      handlePreferenceChange({
                        defaultMotionProfile: event.target.value as
                          | "toppra"
                          | "s_curve"
                          | "smooth",
                      })
                    }
                    className="w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                  >
                    {MOTION_PROFILE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500">
                    {
                      MOTION_PROFILE_OPTIONS.find(
                        (opt) => opt.id === profile.preferences.defaultMotionProfile,
                      )?.detail
                    }
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
