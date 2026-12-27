import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  AtSign,
  CheckCircle2,
  Compass,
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
import {
  buildAuthLoginUrl,
  createControlPlaneRepository,
  normalizeUsername,
  validateUsername,
  type StudioRuntimeEnv,
} from "@hiyelx/workspace-engine";
import type { LegalDocKind } from "../routing/studioRouter.ts";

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

export type AuthScreenMode = "signin" | "register";

export function AuthGateView({
  runtimeEnv,
  mode = "signin",
  takenUsernames = [],
  onChangeMode,
  onSignInGoogle,
  onSignUpEmail,
  onSignInEmail,
  onContinueLocal,
  onOpenLegal,
  onOpenCommunity,
}: {
  readonly runtimeEnv: StudioRuntimeEnv;
  readonly mode?: AuthScreenMode;
  readonly takenUsernames?: readonly string[];
  readonly onChangeMode?: (nextMode: AuthScreenMode) => void;
  readonly onSignInGoogle: (payload?: {
    readonly fullName?: string;
    readonly email?: string;
    readonly username?: string;
    readonly isRegistration?: boolean;
  }) => void;
  readonly onSignUpEmail: (payload: {
    readonly fullName: string;
    readonly username: string;
    readonly email: string;
    readonly password: string;
    readonly roleTitle: string;
    readonly acceptedTerms: boolean;
  }) => string | null;
  readonly onSignInEmail: (payload: {
    readonly email: string;
    readonly password: string;
  }) => string | null;
  readonly onContinueLocal: () => void;
  readonly onOpenLegal?: (doc: LegalDocKind) => void;
  readonly onOpenCommunity?: () => void;
}) {
  const [screenMode, setScreenMode] = useState<AuthScreenMode>(mode);
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [googleClaimStep, setGoogleClaimStep] = useState(false);
  const [googleEmailDraft, setGoogleEmailDraft] = useState("founder@hiyelx.com");
  const [googleNameDraft, setGoogleNameDraft] = useState("Ulas Usakli");
  const [googleUsernameDraft, setGoogleUsernameDraft] = useState("ulas");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setScreenMode(mode);
    setErrorMsg(null);
    setGoogleClaimStep(false);
  }, [mode]);

  const controlPlane = useMemo(() => createControlPlaneRepository(), []);

  const usernameCheck = useMemo(() => {
    const raw = googleClaimStep ? googleUsernameDraft : username;
    if (!raw.trim()) return null;
    return validateUsername(raw, takenUsernames);
  }, [googleClaimStep, googleUsernameDraft, takenUsernames, username]);

  const googleOidcUrl = useMemo(() => {
    const supabaseOAuth = controlPlane.buildGoogleOAuthRedirectUrl(
      `${runtimeEnv.appOrigin}/w/hiyelx-robotics`,
    );
    if (supabaseOAuth) return supabaseOAuth;
    return buildAuthLoginUrl({
      authOrigin: runtimeEnv.authOrigin,
      appOrigin: runtimeEnv.appOrigin,
      returnPath: "/w/hiyelx-robotics",
      providerHint: "google",
    });
  }, [controlPlane, runtimeEnv.appOrigin, runtimeEnv.authOrigin]);

  function switchMode(next: AuthScreenMode) {
    setScreenMode(next);
    setGoogleClaimStep(false);
    setErrorMsg(null);
    onChangeMode?.(next);
  }

  function handleGoogleAction() {
    setErrorMsg(null);
    if (controlPlane.configured) {
      const targetUrl = controlPlane.buildGoogleOAuthRedirectUrl(window.location.origin);
      if (targetUrl && typeof window !== "undefined") {
        window.location.assign(targetUrl);
        return;
      }
    }
    if (screenMode === "register" && !googleClaimStep) {
      setGoogleClaimStep(true);
      return;
    }
    if (googleClaimStep) {
      const check = validateUsername(googleUsernameDraft, takenUsernames);
      if (!check.ok) {
        setErrorMsg(check.error);
        return;
      }
      onSignInGoogle({
        fullName: googleNameDraft.trim() || check.username,
        email: googleEmailDraft.trim() || `${check.username}@gmail.com`,
        username: check.username,
        isRegistration: true,
      });
      return;
    }
    onSignInGoogle({
      fullName: fullName.trim() || googleNameDraft,
      email: email.trim() || googleEmailDraft,
      isRegistration: false,
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    if (screenMode === "register") {
      const cleanHandle = username.trim()
        ? username
        : normalizeUsername(email.split("@")[0] || fullName || "developer");
      const check = validateUsername(cleanHandle, takenUsernames);
      if (!check.ok) {
        setErrorMsg(check.error);
        return;
      }
      if (controlPlane.configured) {
        setSubmitting(true);
        try {
          const available = await controlPlane.checkUsernameAvailable(check.username);
          if (!available) {
            setErrorMsg(`"@${check.username}" is already taken. Choose another handle.`);
            return;
          }
          const remote = await controlPlane.signUpWithEmail({
            email,
            password,
            username: check.username,
            fullName: fullName.trim() || check.username,
          });
          if (!remote.ok) {
            setErrorMsg(remote.error ?? "Registration failed.");
            return;
          }
        } catch {
          setErrorMsg("Could not reach Supabase Auth. Check VITE_SUPABASE_URL and network.");
          return;
        } finally {
          setSubmitting(false);
        }
      }
      const err = onSignUpEmail({
        fullName: fullName.trim(),
        username: check.username,
        email,
        password,
        roleTitle: "Robotics Engineer",
        acceptedTerms: true,
      });
      if (err) setErrorMsg(err);
      return;
    }

    if (controlPlane.configured) {
      setSubmitting(true);
      try {
        const remote = await controlPlane.signInWithEmail({ email, password });
        if (!remote.ok) {
          setErrorMsg(remote.error ?? "Invalid email or password.");
          return;
        }
      } catch {
        setErrorMsg("Could not reach Supabase Auth. Check VITE_SUPABASE_URL and network.");
        return;
      } finally {
        setSubmitting(false);
      }
    }
    const err = onSignInEmail({ email, password });
    if (err) setErrorMsg(err);
  }

  return (
    <section
      aria-label="HIYELX Authentication Gate"
      data-auth-screen={screenMode}
      className="flex min-h-screen flex-1 items-center justify-center bg-[#f4f5f6] px-6 py-10 text-[#111317]"
    >
      <div className="grid w-full max-w-[1020px] overflow-hidden rounded-3xl border border-[#e2e5e9] bg-white shadow-[0_24px_64px_rgba(15,23,42,0.08)] md:grid-cols-[1.04fr_1fr]">
        {/* Left: HIYELX Identity, Workspace Ownership & Open Community Column */}
        <div className="flex flex-col justify-between bg-[#0f1217] p-9 text-slate-100">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <HiyelxLogoMark size={30} />
                <div>
                  <p className="text-sm font-semibold tracking-wide text-white">HIYELX Studio</p>
                  <p className="font-mono text-[10.5px] text-blue-400">
                    auth.hiyelx.com → app.hiyelx.com
                  </p>
                </div>
              </div>
              {onOpenCommunity && (
                <button
                  type="button"
                  onClick={onOpenCommunity}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 font-mono text-[10px] font-medium text-slate-200 transition hover:border-blue-400 hover:text-white"
                >
                  <Compass className="h-3 w-3 text-blue-400" aria-hidden="true" />
                  Community Hub
                </button>
              )}
            </div>

            <h1 className="mt-8 text-2xl font-semibold tracking-tight text-white">
              {screenMode === "register"
                ? "Build, Simulate & Share Open-Source Robots"
                : "Welcome Back to HIYELX Control Plane"}
            </h1>
            <p className="mt-3 text-xs leading-relaxed text-slate-400">
              {screenMode === "register"
                ? "Claim your unique @username developer handle, organize Machines inside Team-scoped Workspaces, and share full robot configurations with the community."
                : "Sign in to access your persistent Workspaces, monitor live IDE & local runtime connectivity, and fork verified community machines."}
            </p>

            <div className="mt-7 space-y-3">
              <div className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
                <Layers className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-white">
                    Workspace-Owned Machines · Team RBAC
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Machines belong to Workspaces and Teams — never fragile browser sessions. Add
                    engineers to a Workspace and grant team-scoped access cleanly.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
                <AtSign className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-white">
                    Developer Profiles (`/@username`) &amp; Open Community
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Publish any Machine with its README, robot.yaml, environment.yaml, routes, and
                    Python SDK code so anyone can fork it into their own Workspace.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-white">Local-First Runtime Guarantee</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    50 Hz HIYELX Pulse, 500 Hz HIYELX Forge (MuJoCo), PolicyShield, and USB/CAN
                    drivers run 100% locally — cloud auth is never required to run a robot.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 flex items-center justify-between border-t border-slate-800 pt-4 font-mono text-[10.5px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              {controlPlane.configured
                ? "Supabase Auth + RLS Connected"
                : "OIDC + S256 PKCE · Local-First Ready"}
            </span>
            <span>HIYELX v2.0</span>
          </div>
        </div>

        {/* Right: Dedicated Sign In (/signin) OR Register (/register) Surface */}
        <div className="flex flex-col justify-between p-9">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 font-mono text-[10.5px] font-medium text-blue-700">
                <Globe className="h-3 w-3" aria-hidden="true" />
                {runtimeEnv.authOrigin.replace(/^https?:\/\//, "")}/{screenMode}
              </div>

              <div
                className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold"
                role="tablist"
                aria-label="Authentication screen"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={screenMode === "signin"}
                  onClick={() => switchMode("signin")}
                  className={`rounded-lg px-3 py-1 transition ${
                    screenMode === "signin"
                      ? "bg-white text-[#111317] shadow-2xs"
                      : "text-slate-500 hover:text-[#111317]"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={screenMode === "register"}
                  onClick={() => switchMode("register")}
                  className={`rounded-lg px-3 py-1 transition ${
                    screenMode === "register"
                      ? "bg-white text-[#111317] shadow-2xs"
                      : "text-slate-500 hover:text-[#111317]"
                  }`}
                >
                  Create Account
                </button>
              </div>
            </div>

            {googleClaimStep ? (
              <div aria-label="Claim Google developer username" className="mt-5 space-y-4">
                <div>
                  <h2 className="text-xl font-semibold tracking-tight text-[#111317]">
                    Claim your HIYELX @username
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Your unique handle powers your public developer profile and community machine
                    packages.
                  </p>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="google-claim-username"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Username (unique)
                    </label>
                    <div className="mt-1 flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/15">
                      <span className="border-r border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-500">
                        @
                      </span>
                      <input
                        id="google-claim-username"
                        type="text"
                        required
                        value={googleUsernameDraft}
                        onChange={(e) => setGoogleUsernameDraft(e.target.value.toLowerCase())}
                        placeholder="ulas"
                        className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-xs text-[#111317] outline-none"
                      />
                    </div>
                    {usernameCheck && (
                      <p
                        className={`mt-1 flex items-center gap-1 font-mono text-[10px] ${
                          usernameCheck.ok ? "text-emerald-700" : "text-rose-600"
                        }`}
                      >
                        {usernameCheck.ok ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Available · app.hiyelx.com/@{usernameCheck.username}
                          </>
                        ) : (
                          usernameCheck.error
                        )}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="google-claim-name"
                        className="block text-[11px] font-semibold text-slate-700"
                      >
                        Display Name
                      </label>
                      <input
                        id="google-claim-name"
                        type="text"
                        value={googleNameDraft}
                        onChange={(e) => setGoogleNameDraft(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-[#111317] outline-none focus:border-blue-500 focus:bg-white"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="google-claim-email"
                        className="block text-[11px] font-semibold text-slate-700"
                      >
                        Google Email
                      </label>
                      <input
                        id="google-claim-email"
                        type="email"
                        value={googleEmailDraft}
                        onChange={(e) => setGoogleEmailDraft(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-[#111317] outline-none focus:border-blue-500 focus:bg-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGoogleClaimStep(false)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleAction}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#111317] px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <GoogleMark />
                    Complete Google Registration
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h2 className="mt-5 text-xl font-semibold tracking-tight text-[#111317]">
                  {screenMode === "register"
                    ? "Create your HIYELX account"
                    : "Sign in to HIYELX Studio"}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {screenMode === "register"
                    ? "Continue with Google or set your email, password, and unique developer username."
                    : "Sign in with Google or your email and password to open your Workspaces."}
                </p>

                {/* Primary Google OAuth Button */}
                <button
                  type="button"
                  onClick={handleGoogleAction}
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

                <form
                  aria-label={screenMode === "register" ? "Register form" : "Sign in form"}
                  onSubmit={handleSubmit}
                  className="space-y-3"
                >
                  {screenMode === "register" && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="auth-username"
                          className="block text-[11px] font-semibold text-slate-700"
                        >
                          Username
                        </label>
                        <div className="mt-1 flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/15">
                          <span className="border-r border-slate-200 bg-slate-100 px-2.5 py-2 font-mono text-xs text-slate-500">
                            @
                          </span>
                          <input
                            id="auth-username"
                            type="text"
                            required
                            value={username}
                            onChange={(event) => setUsername(event.target.value.toLowerCase())}
                            placeholder="your-handle"
                            className="min-w-0 flex-1 bg-transparent px-2.5 py-2 font-mono text-xs text-[#111317] outline-none"
                          />
                        </div>
                        {usernameCheck && (
                          <p
                            className={`mt-1 truncate font-mono text-[10px] ${
                              usernameCheck.ok ? "text-emerald-700" : "text-rose-600"
                            }`}
                          >
                            {usernameCheck.ok
                              ? `hiyelx.com/@${usernameCheck.username}`
                              : usernameCheck.error}
                          </p>
                        )}
                      </div>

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
                          value={fullName}
                          onChange={(event) => setFullName(event.target.value)}
                          placeholder="Ada Lovelace"
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-[#111317] outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Email
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="engineer@hiyelx.com"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-[#111317] outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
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
                      minLength={screenMode === "register" ? 8 : 4}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder={screenMode === "register" ? "Min. 8 characters" : "Enter password"}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-[#111317] outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#111317] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60"
                  >
                    {screenMode === "register" ? (
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {submitting
                      ? "Please wait…"
                      : screenMode === "register"
                        ? "Create Account with Email"
                        : "Sign In"}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  {screenMode === "register" && (
                    <p
                      aria-label="HIYELX legal consent notice"
                      className="pt-1 text-center text-[11px] leading-relaxed text-slate-500"
                    >
                      By signing up, you agree to HIYELX&apos;s{" "}
                      <a
                        href="/legal/terms"
                        onClick={(e) => {
                          if (onOpenLegal) {
                            e.preventDefault();
                            onOpenLegal("terms");
                          }
                        }}
                        className="font-medium text-[#2563eb] underline underline-offset-2 hover:text-blue-800"
                      >
                        Terms of Use
                      </a>
                      ,{" "}
                      <a
                        href="/legal/privacy"
                        onClick={(e) => {
                          if (onOpenLegal) {
                            e.preventDefault();
                            onOpenLegal("privacy");
                          }
                        }}
                        className="font-medium text-[#2563eb] underline underline-offset-2 hover:text-blue-800"
                      >
                        Privacy Policy
                      </a>
                      , and{" "}
                      <a
                        href="/legal/agreement"
                        onClick={(e) => {
                          if (onOpenLegal) {
                            e.preventDefault();
                            onOpenLegal("agreement");
                          }
                        }}
                        className="font-medium text-[#2563eb] underline underline-offset-2 hover:text-blue-800"
                      >
                        End User Agreement
                      </a>
                      .
                    </p>
                  )}
                </form>

                <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    {screenMode === "register"
                      ? "Already have a HIYELX account?"
                      : "Don't have a HIYELX account?"}
                  </span>
                  <button
                    type="button"
                    onClick={() => switchMode(screenMode === "register" ? "signin" : "register")}
                    className="font-semibold text-[#111317] underline underline-offset-2 hover:text-[#2563eb]"
                  >
                    {screenMode === "register" ? "Sign in" : "Create an account"}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onContinueLocal}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700"
                >
                  <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  Continue in Local-First Mode (127.0.0.1)
                </button>
              </>
            )}
          </div>

          <div className="mt-5 flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2.5">
            <div className="min-w-0">
              <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                <ShieldCheck className="mr-1 inline h-3 w-3 text-emerald-600" aria-hidden="true" />
                {controlPlane.configured ? "Supabase OAuth Endpoint" : "Google OIDC + PKCE Ready"}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10px] text-slate-600" title={googleOidcUrl}>
                {googleOidcUrl}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
