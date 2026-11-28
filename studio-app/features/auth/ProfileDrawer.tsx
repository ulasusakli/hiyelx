import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  Plus,
  Shield,
  Sliders,
  Trash2,
  User,
  X,
} from "lucide-react";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import {
  computeInitials,
  generatePersonalApiKey,
  type ApiKeyScope,
  type RbacRole,
  type UserProfile,
} from "@hiyelx/workspace-engine";

const ALL_SCOPES: readonly { readonly id: ApiKeyScope; readonly label: string }[] = [
  { id: "read:fleet", label: "read:fleet" },
  { id: "write:config", label: "write:config" },
  { id: "deploy:staging", label: "deploy:staging" },
  { id: "deploy:stable", label: "deploy:stable" },
];

export function ProfileDrawer({
  open,
  profile,
  effectiveRole,
  workspaceName,
  onClose,
  onUpdateProfile,
  onPreviewAuthGate,
  onPreviewOnboarding,
}: {
  readonly open: boolean;
  readonly profile: UserProfile | null;
  readonly effectiveRole: RbacRole | null;
  readonly workspaceName: string;
  readonly onClose: () => void;
  readonly onUpdateProfile: (next: UserProfile) => void;
  readonly onPreviewAuthGate: () => void;
  readonly onPreviewOnboarding?: () => void;
}) {
  const [fullName, setFullName] = useState(profile?.fullName ?? "Local Engineer");
  const [email, setEmail] = useState(profile?.email ?? "engineer@local.hiyelx");
  const [roleTitle, setRoleTitle] = useState(profile?.roleTitle ?? "Local Workspace Owner");
  const [profileSaved, setProfileSaved] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<readonly ApiKeyScope[]>([
    "read:fleet",
    "write:config",
  ]);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setEmail(profile.email);
    setRoleTitle(profile.roleTitle);
    setProfileSaved(false);
    // Reset local draft only when opening the drawer or switching accounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, profile?.userId]);

  if (!open || !profile) return null;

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

  function handleToggleScope(scope: ApiKeyScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope],
    );
  }

  function handleCreateApiKey() {
    if (!profile) return;
    const { keyRecord, secretOnce } = generatePersonalApiKey(
      newKeyName || "CLI Automation Token",
      selectedScopes,
    );
    onUpdateProfile({
      ...profile,
      apiKeys: [keyRecord, ...profile.apiKeys],
    });
    setNewKeyName("");
    setRevealedSecret(secretOnce);
    setCopiedSecret(false);
  }

  function handleRevokeKey(keyId: string) {
    if (!profile) return;
    onUpdateProfile({
      ...profile,
      apiKeys: profile.apiKeys.filter((k) => k.id !== keyId),
    });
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
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="HIYELX User Profile and Security"
        className="flex h-full w-full max-w-[460px] flex-col border-l border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900 font-mono text-xs font-bold text-white">
              {profile.avatarInitials}
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-950">{profile.fullName}</h2>
              <p className="font-mono text-[11px] text-slate-500">
                {profile.authProvider} · {effectiveRole ?? "workspace_owner"}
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

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Identity Section */}
          <form onSubmit={handleSaveIdentity} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <User className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                {profile.authProvider === "local" ? "Local Account Identity" : "Engineer Identity"}
              </h3>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-700">
                {workspaceName}
              </span>
            </div>

            {profile.authProvider === "local" && (
              <p className="rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] leading-relaxed text-blue-900">
                Saved locally in this browser for <span className="font-mono">hiyelx studio --web</span>.
                Customize your name, email, and role freely; once cloud mode activates, identity will sync from{" "}
                <span className="font-mono font-semibold">auth.hiyelx.com</span>.
              </p>
            )}

            <div>
              <label htmlFor="profile-name" className="block text-[11px] font-medium text-slate-600">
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
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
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
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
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
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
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

          {/* Preferences */}
          <div className="space-y-3 border-t border-slate-100 pt-5">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Sliders className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              Default RDE Preferences
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-medium text-slate-600">
                Physics Engine
                <select
                  aria-label="Default physics engine"
                  value={profile.preferences.defaultPhysicsEngine}
                  onChange={(event) =>
                    handlePreferenceChange({
                      defaultPhysicsEngine: event.target.value as PhysicsEngine,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="kinematic">Kinematic (50 Hz)</option>
                  <option value="mujoco">MuJoCo Rigid-Body</option>
                  <option value="pybullet">PyBullet</option>
                </select>
              </label>

              <label className="text-[11px] font-medium text-slate-600">
                Motion Profile
                <select
                  aria-label="Default motion profile"
                  value={profile.preferences.defaultMotionProfile}
                  onChange={(event) =>
                    handlePreferenceChange({
                      defaultMotionProfile: event.target.value as "toppra" | "s_curve" | "smooth",
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="toppra">TOPP-RA Optimal</option>
                  <option value="s_curve">S-Curve Jerk-Limited</option>
                  <option value="smooth">Minimum-Jerk Quintic</option>
                </select>
              </label>
            </div>
          </div>

          {/* Personal API Keys */}
          <div className="space-y-3 border-t border-slate-100 pt-5">
            <div className="flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <KeyRound className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                Scoped API Keys ({profile.apiKeys.length})
              </h3>
              <span className="font-mono text-[10px] text-slate-400">hiyelx deploy / CLI</span>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="New API key name"
                  value={newKeyName}
                  onChange={(event) => setNewKeyName(event.target.value)}
                  placeholder="Key label (e.g. Bursa CI Deploy)"
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={handleCreateApiKey}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Generate Key
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {ALL_SCOPES.map((scope) => {
                  const active = selectedScopes.includes(scope.id);
                  return (
                    <button
                      key={scope.id}
                      type="button"
                      onClick={() => handleToggleScope(scope.id)}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                        active
                          ? "border-blue-300 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-white text-slate-500"
                      }`}
                    >
                      {scope.label}
                    </button>
                  );
                })}
              </div>

              {revealedSecret && (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
                  <p className="text-[10.5px] font-semibold text-emerald-800">
                    Copy this token now — it will not be shown again:
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-[11px] text-emerald-950">
                      {revealedSecret}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(revealedSecret);
                        setCopiedSecret(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-1 text-[10px] font-semibold text-white"
                    >
                      {copiedSecret ? (
                        <Check className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {copiedSecret ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              {profile.apiKeys.map((key) => (
                <div
                  key={key.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-800">{key.name}</p>
                    <p className="font-mono text-[10.5px] text-slate-400">
                      {key.prefix}•••• · {key.scopes.join(", ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Revoke ${key.name}`}
                    onClick={() => handleRevokeKey(key.id)}
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Auth.hiyelx.com Session Controls */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Shield className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              Authentication Boundary
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Local Studio (<span className="font-mono">127.0.0.1</span>) operates offline without
              login. Test the production <span className="font-mono">auth.hiyelx.com</span> →{" "}
              <span className="font-mono">app.hiyelx.com</span> sign-in flow at any time.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPreviewAuthGate();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-blue-400 hover:text-blue-700"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Switch Account / Preview auth.hiyelx.com
              </button>
              {onPreviewOnboarding && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onPreviewOnboarding();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
                >
                  Preview First-Run Onboarding
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
