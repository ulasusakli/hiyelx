import { useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Cpu,
  Globe,
  Layers,
  Lock,
  Mail,
  ShieldCheck,
  UserPlus,
  WifiOff,
} from "lucide-react";
import { HiyelxLogoMark } from "@hiyelx/ui";
import { buildAuthLoginUrl, type StudioRuntimeEnv } from "@hiyelx/workspace-engine";

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.44 1.14-4.06 1.14-3.12 0-5.77-2.11-6.71-4.95H1.29v3.09A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29V6.62H1.29a12 12 0 0 0 0 10.76l4-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l4 3.09c.94-2.84 3.59-4.94 6.71-4.94z"
      />
    </svg>
  );
}

export function AuthGateView({
  runtimeEnv,
  onSignInGoogle,
  onSignUpEmail,
  onSignInEmail,
  onContinueLocal,
}: {
  readonly runtimeEnv: StudioRuntimeEnv;
  readonly onSignInGoogle: (payload?: { readonly fullName?: string; readonly email?: string }) => void;
  readonly onSignUpEmail: (payload: {
    readonly fullName: string;
    readonly email: string;
    readonly password: string;
    readonly roleTitle: string;
  }) => string | null;
  readonly onSignInEmail: (payload: {
    readonly email: string;
    readonly password: string;
  }) => string | null;
  readonly onContinueLocal: () => void;
}) {
  const [authTab, setAuthTab] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("Ulas Usakli");
  const [email, setEmail] = useState("founder@hiyelx.com");
  const [password, setPassword] = useState("hiyelx-demo-2026");
  const [roleTitle, setRoleTitle] = useState("Robotics Systems Architect");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const googleOidcUrl = buildAuthLoginUrl({
    authOrigin: runtimeEnv.authOrigin,
    appOrigin: runtimeEnv.appOrigin,
    returnPath: "/w/hiyelx-robotics",
    providerHint: "google",
  });

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    if (authTab === "signup") {
      const err = onSignUpEmail({ fullName, email, password, roleTitle });
      if (err) setErrorMsg(err);
    } else {
      const err = onSignInEmail({ email, password });
      if (err) setErrorMsg(err);
    }
  }

  return (
    <section
      aria-label="HIYELX Authentication Gate"
      className="flex min-h-screen flex-1 items-center justify-center bg-[#f6f8fb] px-6 py-10 text-slate-900"
    >
      <div className="grid w-full max-w-[1000px] overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_24px_64px_rgba(15,23,42,0.08)] md:grid-cols-[1.06fr_1fr]">
        {/* Left: HIYELX Brand & Architecture Pillar Column */}
        <div className="flex flex-col justify-between bg-slate-950 p-9 text-slate-100">
          <div>
            <div className="flex items-center gap-2.5">
              <HiyelxLogoMark size={30} />
              <div>
                <p className="text-sm font-semibold tracking-wide text-white">HIYELX Studio</p>
                <p className="font-mono text-[10.5px] text-blue-400">
                  auth.hiyelx.com → app.hiyelx.com
                </p>
              </div>
            </div>

            <h1 className="mt-8 text-2xl font-semibold tracking-tight text-white">
              Machine-First Robotics Configuration & Simulation Control Plane
            </h1>
            <p className="mt-3 text-xs leading-relaxed text-slate-400">
              Sign in with Google or create your engineer account via{" "}
              <span className="font-mono text-slate-200">auth.hiyelx.com</span> to organize
              Workspaces, Locations (Teams), and bespoke Multi-Part Machines.
            </p>

            <div className="mt-7 space-y-3.5">
              <div className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
                <Layers className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-white">
                    Workspace › Location (Team) › Machine
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Locations isolate team access cleanly. Every Machine is created bespoke and
                    configured via Blocks, Assisted Setup, Templates, or direct YAML/JSON.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-white">Local-First Runtime Guarantee</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Single-user Pre-Seed Workspaces run 50 Hz TOPP-RA control and{" "}
                    <span className="font-mono text-slate-300">history.sqlite3</span> completely
                    offline with zero vendor or cloud lock-in.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-white">
                    Single-Owner Today · Team Invites Post-Seed
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Manage multiple Workspaces under one engineer profile now; multi-member RBAC
                    invitations activate cleanly post-seed.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 flex items-center justify-between border-t border-slate-800 pt-4 font-mono text-[10.5px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              OIDC + S256 PKCE · Single-Owner Pre-Seed
            </span>
            <span>HIYELX v1.0</span>
          </div>
        </div>

        {/* Right: Google OAuth + Email Sign In / Sign Up Card */}
        <div className="flex flex-col justify-between p-9">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-mono text-[10.5px] font-medium text-blue-700">
                <Globe className="h-3 w-3" aria-hidden="true" />
                {runtimeEnv.authOrigin.replace(/^https?:\/\//, "")}
              </div>

              <div
                className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold"
                role="tablist"
                aria-label="Authentication mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "signin"}
                  onClick={() => {
                    setAuthTab("signin");
                    setErrorMsg(null);
                  }}
                  className={`rounded-lg px-3 py-1 transition ${
                    authTab === "signin"
                      ? "bg-white text-slate-950 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === "signup"}
                  onClick={() => {
                    setAuthTab("signup");
                    setErrorMsg(null);
                  }}
                  className={`rounded-lg px-3 py-1 transition ${
                    authTab === "signup"
                      ? "bg-white text-slate-950 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  Create Account
                </button>
              </div>
            </div>

            <h2 className="mt-4 text-xl font-semibold tracking-tight text-slate-950">
              {authTab === "signup" ? "Create your HIYELX account" : "Sign in to HIYELX Studio"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {authTab === "signup"
                ? "Register with Email or Google to provision your personal robotics Workspace."
                : "Continue with Google or your registered Email to access your Workspaces."}
            </p>

            {/* Primary Google OAuth Button */}
            <button
              type="button"
              onClick={() => onSignInGoogle({ fullName, email })}
              className="mt-5 inline-flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
            >
              <GoogleMark />
              Continue with Google
            </button>

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="font-mono text-[10px] tracking-wider text-slate-400 uppercase">
                or with email
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mb-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {authTab === "signup" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Full Name
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder="Ada Lovelace"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-role"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Engineering Role
                    </label>
                    <input
                      id="auth-role"
                      type="text"
                      value={roleTitle}
                      onChange={(event) => setRoleTitle(event.target.value)}
                      placeholder="Robotics Engineer"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Work Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="engineer@hiyelx.com"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={authTab === "signup" ? 8 : 4}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Min. 8 characters"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                />
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
              >
                {authTab === "signup" ? (
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {authTab === "signup" ? "Create Account with Email" : "Sign in with Email"}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>

            <button
              type="button"
              onClick={onContinueLocal}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
            >
              <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              Continue in Local-First Mode (127.0.0.1)
            </button>
          </div>

          <div className="mt-5 rounded-xl border border-slate-200/80 bg-slate-50 p-3">
            <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
              Google OIDC + PKCE Endpoint Preview
            </p>
            <p
              className="mt-1 truncate font-mono text-[10.5px] text-slate-600"
              title={googleOidcUrl}
            >
              {googleOidcUrl}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
