import { useEffect, useState } from "react";
import { Check, Cpu, Plug, Sliders, User, X } from "lucide-react";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import {
  computeInitials,
  type RbacRole,
  type UserProfile,
} from "@hiyelx/workspace-engine";

type ProfileDrawerTab = "profile" | "preferences";

const ENGINE_OPTIONS: readonly {
  readonly id: PhysicsEngine;
  readonly name: string;
  readonly rate: string;
  readonly description: string;
}[] = [
  {
    id: "kinematic",
    name: "HIYELX Pulse",
    rate: "50 Hz",
    description: "Fast kinematic solver for instant 3D motion planning and live SDK control.",
  },
  {
    id: "mujoco",
    name: "HIYELX Forge",
    rate: "500 Hz",
    description: "Rigid-body dynamics with gravity, torque limits, and contact verification.",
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
    detail: "Fastest dynamically feasible path within velocity and acceleration limits.",
  },
  {
    id: "s_curve",
    label: "S-Curve Jerk-Limited",
    detail: "Smooth acceleration ramps for low-vibration industrial manipulators.",
  },
  {
    id: "smooth",
    label: "Minimum-Jerk Quintic",
    detail: "Gentle continuous-jerk trajectories for inspection and optical rigs.",
  },
];

export function ProfileDrawer({
  open,
  profile,
  effectiveRole,
  workspaceName,
  onClose,
  onUpdateProfile,
}: {
  readonly open: boolean;
  readonly profile: UserProfile | null;
  readonly effectiveRole: RbacRole | null;
  readonly workspaceName: string;
  readonly onClose: () => void;
  readonly onUpdateProfile: (next: UserProfile) => void;
}) {
  const [activeTab, setActiveTab] = useState<ProfileDrawerTab>("profile");
  const [fullName, setFullName] = useState(profile?.fullName ?? "Local Engineer");
  const [email, setEmail] = useState(profile?.email ?? "engineer@local.hiyelx");
  const [roleTitle, setRoleTitle] = useState(profile?.roleTitle ?? "Local Workspace Owner");
  const [profileSaved, setProfileSaved] = useState(false);
  const [prefsSaved, setPrefsSaved] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setEmail(profile.email);
    setRoleTitle(profile.roleTitle);
    setProfileSaved(false);
    setPrefsSaved(false);
    setActiveTab("profile");
    // Reset local draft only when opening the drawer or switching accounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, profile?.userId]);

  if (!open || !profile) return null;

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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/30 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="HIYELX User Profile and Preferences"
        className="flex h-full w-full max-w-[420px] flex-col border-l border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 font-mono text-xs font-bold text-white">
              {profile.avatarInitials}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-950">{profile.fullName}</h2>
              <p className="truncate text-[11px] text-slate-500">
                {profile.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close profile panel"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* 2 Clean Tabs: Profile · Preferences */}
        <div className="border-b border-slate-200/80 px-5 pt-2.5 pb-2.5">
          <div
            role="tablist"
            aria-label="Profile settings sections"
            className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100/80 p-1"
          >
            {(
              [
                { id: "profile" as const, label: "Profile", icon: User },
                { id: "preferences" as const, label: "Preferences", icon: Sliders },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-white text-slate-950 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${active ? "text-blue-600" : "text-slate-400"}`}
                    aria-hidden="true"
                  />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {activeTab === "profile" ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
                <div>
                  <p className="text-[10.5px] font-medium text-slate-500">Active Workspace</p>
                  <p className="text-xs font-semibold text-slate-900">{workspaceName}</p>
                </div>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700">
                  {effectiveRole === "workspace_owner" ? "Owner" : (effectiveRole ?? "Owner")}
                </span>
              </div>

              <form onSubmit={handleSaveIdentity} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="profile-name"
                    className="block text-[11px] font-medium text-slate-600"
                  >
                    Full Name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    value={fullName}
                    onChange={(event) => {
                      setFullName(event.target.value);
                      setProfileSaved(false);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-email"
                    className="block text-[11px] font-medium text-slate-600"
                  >
                    Email
                  </label>
                  <input
                    id="profile-email"
                    type="email"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setProfileSaved(false);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-title"
                    className="block text-[11px] font-medium text-slate-600"
                  >
                    Role Title
                  </label>
                  <input
                    id="profile-title"
                    type="text"
                    value={roleTitle}
                    onChange={(event) => {
                      setRoleTitle(event.target.value);
                      setProfileSaved(false);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10"
                  />
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                  >
                    Save Profile
                  </button>
                  {profileSaved && (
                    <span
                      role="status"
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Profile saved locally
                    </span>
                  )}
                </div>
              </form>

              <p className="border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-400">
                Local-First Edition · Saved in this browser for{" "}
                <span className="font-mono text-slate-500">hiyelx studio</span>. No cloud login
                required.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Simulation Engine Selection */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    Default Simulation Engine
                  </h3>
                  {prefsSaved && (
                    <span
                      role="status"
                      className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold text-emerald-700"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                      Saved
                    </span>
                  )}
                </div>

                <div
                  role="radiogroup"
                  aria-label="Default simulation engine"
                  className="space-y-2"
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
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          checked
                            ? "border-blue-500 bg-blue-50/40 ring-1 ring-blue-500/20"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-950">{eng.name}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                              checked
                                ? "bg-blue-100 text-blue-700"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {eng.rate}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                          {eng.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Motion Profile */}
              <div className="space-y-2 border-t border-slate-100 pt-4">
                <label
                  htmlFor="default-motion-profile"
                  className="block text-xs font-semibold text-slate-900"
                >
                  Default Motion Profile
                </label>
                <select
                  id="default-motion-profile"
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
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500"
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

              {/* Machine Credentials Pointer */}
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Plug className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  Python SDK Credentials
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  Loopback credentials (<span className="font-mono text-slate-700">api-key.json</span>)
                  are scoped per machine inside the top-level{" "}
                  <span className="font-semibold text-slate-700">Connect</span> tab.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
