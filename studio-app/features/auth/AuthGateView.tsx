import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Compass,
  Cpu,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MailCheck,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { HiyelxLogoMark } from "@hiyelx/ui";
import {
  createControlPlaneRepository,
  evaluatePasswordRules,
  evaluateUsernameRules,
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

const STRENGTH_BAR_COLORS: Readonly<Record<0 | 1 | 2 | 3 | 4, string>> = {
  0: "bg-slate-200",
  1: "bg-rose-500",
  2: "bg-amber-500",
  3: "bg-blue-500",
  4: "bg-emerald-500",
};

const STRENGTH_BADGE_STYLES: Readonly<Record<0 | 1 | 2 | 3 | 4, string>> = {
  0: "border-slate-200 bg-slate-100 text-slate-500",
  1: "border-rose-200 bg-rose-50 text-rose-700",
  2: "border-amber-200 bg-amber-50 text-amber-700",
  3: "border-blue-200 bg-blue-50 text-blue-700",
  4: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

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
  onOpenHome,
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
    readonly remoteUser?: {
      readonly userId?: string;
      readonly email: string;
      readonly username?: string;
      readonly fullName?: string;
      readonly accessToken?: string;
      readonly refreshToken?: string;
    };
  }) => string | null;
  readonly onSignInEmail: (payload: {
    readonly email: string;
    readonly password: string;
    readonly remoteUser?: {
      readonly userId?: string;
      readonly email: string;
      readonly username?: string;
      readonly fullName?: string;
      readonly accessToken?: string;
      readonly refreshToken?: string;
    };
  }) => string | null;
  readonly onContinueLocal: () => void;
  readonly onOpenLegal?: (doc: LegalDocKind) => void;
  readonly onOpenCommunity?: () => void;
  readonly onOpenHome?: () => void;
}) {
  const [screenMode, setScreenMode] = useState<AuthScreenMode>(mode);
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [googleClaimStep, setGoogleClaimStep] = useState(false);
  const [googleEmailDraft, setGoogleEmailDraft] = useState("founder@hiyelx.com");
  const [googleNameDraft, setGoogleNameDraft] = useState("Ulas Usakli");
  const [googleUsernameDraft, setGoogleUsernameDraft] = useState("ulas");
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setScreenMode(mode);
    setErrorMsg(null);
    setGoogleClaimStep(false);
    setConfirmationEmail(null);
  }, [mode]);

  const controlPlane = useMemo(() => createControlPlaneRepository(), []);

  // When Supabase is connected, Supabase's `profiles` table is authoritative for uniqueness —
  // never let stale local preview browser accounts falsely block a fresh cloud signup.
  const effectiveTakenUsernames = useMemo(
    () => (controlPlane.configured ? (["hiyelx"] as const) : takenUsernames),
    [controlPlane.configured, takenUsernames],
  );

  const activeUsernameInput = googleClaimStep ? googleUsernameDraft : username;
  const usernameEval = useMemo(
    () => evaluateUsernameRules(activeUsernameInput, effectiveTakenUsernames),
    [activeUsernameInput, effectiveTakenUsernames],
  );
  const passwordEval = useMemo(() => evaluatePasswordRules(password), [password]);

  const displayOriginHost = useMemo(
    () => runtimeEnv.authOrigin.replace(/^https?:\/\//, "").replace(/\/+$/, ""),
    [runtimeEnv.authOrigin],
  );

  function switchMode(next: AuthScreenMode) {
    setScreenMode(next);
    setGoogleClaimStep(false);
    setConfirmationEmail(null);
    setErrorMsg(null);
    onChangeMode?.(next);
  }

  function handleGoogleAction() {
    setErrorMsg(null);
    if (controlPlane.configured) {
      const redirectOrigin =
        typeof window !== "undefined" && window.location?.origin
          ? window.location.origin
          : runtimeEnv.appOrigin;
      const targetUrl = controlPlane.buildGoogleOAuthRedirectUrl(redirectOrigin);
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
      const check = validateUsername(googleUsernameDraft, effectiveTakenUsernames);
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
      const check = validateUsername(cleanHandle, effectiveTakenUsernames);
      if (!check.ok) {
        setErrorMsg(check.error);
        return;
      }
      if (!passwordEval.ok) {
        setErrorMsg(passwordEval.firstError ?? "Password does not meet security requirements.");
        return;
      }
      if (controlPlane.configured) {
        setSubmitting(true);
        try {
          const availability = await controlPlane.checkUsernameAvailable(check.username);
          // Only block on a confirmed `taken` response. If the pre-check endpoint returns an
          // HTTP/network error, proceed cleanly to Supabase Auth signup so the database unique
          // constraint is authoritative and any real Supabase error surfaces transparently.
          if (availability.status === "taken") {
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
          if (remote.requiresEmailConfirmation) {
            setConfirmationEmail(remote.email ?? email.trim().toLowerCase());
            return;
          }
          const err = onSignUpEmail({
            fullName: remote.fullName ?? (fullName.trim() || check.username),
            username: remote.username ?? check.username,
            email: remote.email ?? email,
            password,
            roleTitle: "Robotics Engineer",
            acceptedTerms: true,
            remoteUser: {
              ...(remote.userId ? { userId: remote.userId } : {}),
              email: remote.email ?? email,
              username: remote.username ?? check.username,
              fullName: remote.fullName ?? (fullName.trim() || check.username),
              ...(remote.accessToken ? { accessToken: remote.accessToken } : {}),
              ...(remote.refreshToken ? { refreshToken: remote.refreshToken } : {}),
            },
          });
          if (err) setErrorMsg(err);
          return;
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
        const err = onSignInEmail({
          email: remote.email ?? email,
          password,
          remoteUser: {
            ...(remote.userId ? { userId: remote.userId } : {}),
            email: remote.email ?? email,
            ...(remote.username ? { username: remote.username } : {}),
            ...(remote.fullName ? { fullName: remote.fullName } : {}),
            ...(remote.accessToken ? { accessToken: remote.accessToken } : {}),
            ...(remote.refreshToken ? { refreshToken: remote.refreshToken } : {}),
          },
        });
        if (err) setErrorMsg(err);
        return;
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
      className="flex min-h-screen flex-1 flex-col bg-[#f4f5f6] text-[#111317]"
      style={{
        backgroundImage: "radial-gradient(#d8dde6 1px, transparent 1px)",
        backgroundSize: "24px 24px",
      }}
    >
      {/* Top Studio Chrome Bar — matches HIYELX Studio & LegalDocumentView rhythm */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-[#e2e5e9] bg-white/95 px-5 backdrop-blur-sm sm:px-8">
        <div className="flex items-center gap-2.5">
          {onOpenHome ? (
            <button
              type="button"
              onClick={onOpenHome}
              aria-label="Back to HIYELX Home"
              className="flex items-center gap-2.5 rounded-lg transition hover:opacity-80"
            >
              <HiyelxLogoMark size={26} />
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] font-semibold tracking-[0.08em] text-[#111317]">
                  HIYELX
                </span>
                <span className="hidden font-mono text-[10.5px] font-medium text-slate-400 sm:inline">
                  STUDIO v2.0
                </span>
              </div>
            </button>
          ) : (
            <>
              <HiyelxLogoMark size={26} />
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] font-semibold tracking-[0.08em] text-[#111317]">
                  HIYELX
                </span>
                <span className="hidden font-mono text-[10.5px] font-medium text-slate-400 sm:inline">
                  STUDIO v2.0
                </span>
              </div>
            </>
          )}
          <span className="hidden h-4 w-px bg-[#e2e5e9] md:inline-block" aria-hidden="true" />
          <span className="hidden font-mono text-[10.5px] text-slate-500 md:inline">
            {displayOriginHost}/{screenMode}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onOpenCommunity && (
            <button
              type="button"
              onClick={onOpenCommunity}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2e5e9] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-[#cbd5e1] hover:bg-slate-50 hover:text-[#111317]"
            >
              <Compass className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
              Community Hub
            </button>
          )}
          <span className="hidden items-center gap-1.5 rounded-full border border-[#e2e5e9] bg-[#f8fafc] px-2.5 py-1 font-mono text-[10px] font-medium text-slate-600 sm:inline-flex">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                controlPlane.configured ? "bg-emerald-500" : "bg-blue-500"
              }`}
              aria-hidden="true"
            />
            {controlPlane.configured ? "Supabase Auth" : "Local-First Preview"}
          </span>
        </div>
      </header>

      {/* Main Centered Precision Auth Canvas */}
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
        <div
          className={`w-full overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-[0_14px_44px_rgba(15,23,42,0.06)] ${
            screenMode === "register" ? "max-w-[492px]" : "max-w-[432px]"
          }`}
        >
          {/* Precision HIYELX top rail */}
          <div
            className="h-[3px] w-full bg-gradient-to-r from-[#111317] via-[#2563eb] to-[#38bdf8]"
            aria-hidden="true"
          />

          <div className="p-6 sm:p-8">
            {/* Card Header + Screen Mode Segmented Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2">
                <HiyelxLogoMark size={28} />
                <span className="font-mono text-[10.5px] font-semibold tracking-[0.12em] text-slate-500 uppercase">
                  Control Plane
                </span>
              </div>

              <div
                className="inline-flex rounded-xl border border-[#e2e5e9] bg-[#f4f5f6] p-0.5 text-[11.5px] font-semibold"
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

            {confirmationEmail ? (
              <div aria-label="Email confirmation required" className="mt-6 space-y-5">
                <div className="flex flex-col items-center rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-6 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
                    <MailCheck className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h1 className="mt-3.5 text-lg font-semibold tracking-tight text-[#111317]">
                    Confirm your email address
                  </h1>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    We sent a verification link to{" "}
                    <span className="font-mono font-semibold text-[#111317]">
                      {confirmationEmail}
                    </span>
                    . Open the link to activate your HIYELX account, then sign in below.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEmail(confirmationEmail);
                    switchMode("signin");
                  }}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#111317] px-4 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  Continue to Sign In
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : googleClaimStep ? (
              <div aria-label="Claim Google developer username" className="mt-6 space-y-4">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-[#111317]">
                    Claim your HIYELX @username
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Your handle powers your developer profile and open community robot packages.
                  </p>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="google-claim-username"
                      className="block text-[11.5px] font-semibold text-slate-700"
                    >
                      Username (unique)
                    </label>
                    <div className="mt-1 flex h-10 items-center overflow-hidden rounded-xl border border-[#d6dae0] bg-[#f8fafc] transition focus-within:border-[#2563eb] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#2563eb]/15">
                      <span className="flex h-full items-center border-r border-[#e2e5e9] bg-[#f1f5f9] px-3 font-mono text-xs text-slate-500">
                        @
                      </span>
                      <input
                        id="google-claim-username"
                        type="text"
                        required
                        value={googleUsernameDraft}
                        onChange={(e) =>
                          setGoogleUsernameDraft(e.target.value.replace(/^@+/, "").toLowerCase())
                        }
                        placeholder="ulas"
                        className="min-w-0 flex-1 bg-transparent px-3 font-mono text-xs text-[#111317] outline-none"
                      />
                      {googleUsernameDraft.trim() && (
                        <span className="pr-3">
                          {usernameEval.ok ? (
                            <CheckCircle2
                              className="h-4 w-4 text-emerald-600"
                              aria-hidden="true"
                            />
                          ) : (
                            <AlertCircle className="h-4 w-4 text-rose-500" aria-hidden="true" />
                          )}
                        </span>
                      )}
                    </div>
                    {googleUsernameDraft.trim() && (
                      <p
                        className={`mt-1.5 flex items-center gap-1 font-mono text-[10.5px] ${
                          usernameEval.ok ? "text-emerald-700" : "text-rose-600"
                        }`}
                      >
                        {usernameEval.ok ? (
                          <>
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Available · hiyelx.com/@{usernameEval.cleaned}
                          </>
                        ) : (
                          usernameEval.error
                        )}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="google-claim-name"
                        className="block text-[11.5px] font-semibold text-slate-700"
                      >
                        Display Name
                      </label>
                      <input
                        id="google-claim-name"
                        type="text"
                        value={googleNameDraft}
                        onChange={(e) => setGoogleNameDraft(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl border border-[#d6dae0] bg-[#f8fafc] px-3 text-xs text-[#111317] outline-none transition focus:border-[#2563eb] focus:bg-white focus:ring-2 focus:ring-[#2563eb]/15"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="google-claim-email"
                        className="block text-[11.5px] font-semibold text-slate-700"
                      >
                        Google Email
                      </label>
                      <input
                        id="google-claim-email"
                        type="email"
                        value={googleEmailDraft}
                        onChange={(e) => setGoogleEmailDraft(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl border border-[#d6dae0] bg-[#f8fafc] px-3 text-xs text-[#111317] outline-none transition focus:border-[#2563eb] focus:bg-white focus:ring-2 focus:ring-[#2563eb]/15"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setGoogleClaimStep(false)}
                    className="h-10 rounded-xl border border-[#d6dae0] bg-white px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleAction}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#111317] px-4 text-xs font-semibold text-white transition hover:bg-slate-800"
                  >
                    <GoogleMark />
                    Complete Google Registration
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="mt-6">
                  <h1 className="text-[22px] font-semibold tracking-tight text-[#111317]">
                    {screenMode === "register"
                      ? "Create your HIYELX account"
                      : "Sign in to HIYELX Studio"}
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    {screenMode === "register"
                      ? "Claim your unique @username handle to build, simulate, and share robots."
                      : "Access your persistent Workspaces, members, and connected local runtimes."}
                  </p>
                </div>

                {/* Primary Google OAuth Button */}
                <button
                  type="button"
                  onClick={handleGoogleAction}
                  className="mt-5 inline-flex h-10 w-full items-center justify-center gap-2.5 rounded-xl border border-[#d6dae0] bg-white px-4 text-xs font-semibold text-[#111317] shadow-2xs transition hover:border-[#94a3b8] hover:bg-[#f8fafc]"
                >
                  <GoogleMark />
                  Continue with Google
                </button>

                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-[#e8ebef]" />
                  <span className="font-mono text-[10px] tracking-[0.12em] text-slate-400 uppercase">
                    or continue with email
                  </span>
                  <div className="h-px flex-1 bg-[#e8ebef]" />
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <form
                  aria-label={screenMode === "register" ? "Register form" : "Sign in form"}
                  onSubmit={handleSubmit}
                  className="space-y-4"
                >
                  {screenMode === "register" && (
                    <>
                      <div>
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="auth-username"
                            className="block text-[11.5px] font-semibold text-slate-700"
                          >
                            Username
                          </label>
                          {username.trim() && usernameEval.ok && (
                            <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-medium text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              hiyelx.com/@{usernameEval.cleaned}
                            </span>
                          )}
                        </div>
                        <div
                          className={`mt-1 flex h-10 items-center overflow-hidden rounded-xl border bg-[#f8fafc] transition focus-within:bg-white focus-within:ring-2 ${
                            username.trim() && !usernameEval.ok
                              ? "border-rose-300 focus-within:border-rose-500 focus-within:ring-rose-500/15"
                              : username.trim() && usernameEval.ok
                                ? "border-emerald-300 focus-within:border-emerald-500 focus-within:ring-emerald-500/15"
                                : "border-[#d6dae0] focus-within:border-[#2563eb] focus-within:ring-[#2563eb]/15"
                          }`}
                        >
                          <span className="flex h-full items-center border-r border-[#e2e5e9] bg-[#f1f5f9] px-3 font-mono text-xs text-slate-500">
                            @
                          </span>
                          <input
                            id="auth-username"
                            type="text"
                            required
                            autoComplete="username"
                            value={username}
                            onChange={(event) =>
                              setUsername(event.target.value.replace(/^@+/, "").toLowerCase())
                            }
                            placeholder="your-handle"
                            className="min-w-0 flex-1 bg-transparent px-3 font-mono text-xs text-[#111317] outline-none placeholder:text-slate-400"
                          />
                          {username.trim() && (
                            <span className="pr-3">
                              {usernameEval.ok ? (
                                <CheckCircle2
                                  className="h-4 w-4 text-emerald-600"
                                  aria-hidden="true"
                                />
                              ) : (
                                <AlertCircle className="h-4 w-4 text-rose-500" aria-hidden="true" />
                              )}
                            </span>
                          )}
                        </div>

                        {/* Live Username Rules Checklist */}
                        <div
                          aria-label="Username requirements"
                          className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1"
                        >
                          {usernameEval.rules.map((rule) => (
                            <span
                              key={rule.id}
                              data-rule-id={rule.id}
                              data-rule-met={String(rule.met)}
                              className={`inline-flex items-center gap-1 text-[10.5px] transition ${
                                rule.met ? "font-medium text-emerald-700" : "text-slate-400"
                              }`}
                            >
                              {rule.met ? (
                                <CheckCircle2
                                  className="h-3 w-3 shrink-0 text-emerald-600"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Circle
                                  className="h-3 w-3 shrink-0 text-slate-300"
                                  aria-hidden="true"
                                />
                              )}
                              {rule.label}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="auth-fullname"
                            className="block text-[11.5px] font-semibold text-slate-700"
                          >
                            Full Name
                          </label>
                          <span className="font-mono text-[10px] text-slate-400">Optional</span>
                        </div>
                        <input
                          id="auth-fullname"
                          type="text"
                          autoComplete="name"
                          value={fullName}
                          onChange={(event) => setFullName(event.target.value)}
                          placeholder="Ada Lovelace"
                          className="mt-1 h-10 w-full rounded-xl border border-[#d6dae0] bg-[#f8fafc] px-3.5 text-xs text-[#111317] outline-none transition placeholder:text-slate-400 focus:border-[#2563eb] focus:bg-white focus:ring-2 focus:ring-[#2563eb]/15"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-[11.5px] font-semibold text-slate-700"
                    >
                      Email
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="engineer@hiyelx.com"
                      className="mt-1 h-10 w-full rounded-xl border border-[#d6dae0] bg-[#f8fafc] px-3.5 text-xs text-[#111317] outline-none transition placeholder:text-slate-400 focus:border-[#2563eb] focus:bg-white focus:ring-2 focus:ring-[#2563eb]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="auth-password"
                      className="block text-[11.5px] font-semibold text-slate-700"
                    >
                      Password
                    </label>
                    <div className="mt-1 flex h-10 items-center overflow-hidden rounded-xl border border-[#d6dae0] bg-[#f8fafc] transition focus-within:border-[#2563eb] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#2563eb]/15">
                      <input
                        id="auth-password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete={
                          screenMode === "register" ? "new-password" : "current-password"
                        }
                        minLength={screenMode === "register" ? 8 : 4}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={
                          screenMode === "register"
                            ? "Create a strong password"
                            : "Enter your password"
                        }
                        className="min-w-0 flex-1 bg-transparent px-3.5 text-xs text-[#111317] outline-none placeholder:text-slate-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="flex h-full items-center px-3 text-slate-400 transition hover:text-slate-700"
                      >
                        {showPassword ? (
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {/* Explicit Password Requirements Checklist with Live Green Checkmarks */}
                    {screenMode === "register" && (
                      <div
                        aria-label="Password requirements"
                        className="mt-2.5 rounded-xl border border-[#e6e9ee] bg-[#f8fafc] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                            Password Requirements
                          </span>
                          <div className="flex items-center gap-2">
                            <div
                              className="flex items-center gap-1"
                              aria-label={`Password strength: ${passwordEval.strengthLabel}`}
                            >
                              {([1, 2, 3, 4] as const).map((segment) => (
                                <span
                                  key={segment}
                                  className={`h-1.5 w-5 rounded-full transition-colors ${
                                    passwordEval.score >= segment
                                      ? STRENGTH_BAR_COLORS[passwordEval.score]
                                      : "bg-slate-200"
                                  }`}
                                />
                              ))}
                            </div>
                            <span
                              className={`rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                                STRENGTH_BADGE_STYLES[passwordEval.score]
                              }`}
                            >
                              {passwordEval.strengthLabel}
                            </span>
                          </div>
                        </div>

                        <ul className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {passwordEval.rules.map((rule) => (
                            <li
                              key={rule.id}
                              data-rule-id={rule.id}
                              data-rule-met={String(rule.met)}
                              className={`flex items-center gap-1.5 text-[11px] transition-colors ${
                                rule.met ? "font-medium text-emerald-700" : "text-slate-500"
                              }`}
                            >
                              {rule.met ? (
                                <CheckCircle2
                                  className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Circle
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{rule.label}</span>
                              {!rule.required && (
                                <span className="ml-auto font-mono text-[9px] text-slate-400">
                                  optional
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#111317] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60"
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
                      className="pt-0.5 text-center text-[11px] leading-relaxed text-slate-500"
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

                <div className="mt-5 flex items-center justify-between border-t border-[#eceef1] pt-4 text-xs text-slate-500">
                  <span>
                    {screenMode === "register"
                      ? "Already have a HIYELX account?"
                      : "Don't have a HIYELX account?"}
                  </span>
                  <button
                    type="button"
                    onClick={() => switchMode(screenMode === "register" ? "signin" : "register")}
                    className="font-semibold text-[#111317] underline underline-offset-2 transition hover:text-[#2563eb]"
                  >
                    {screenMode === "register" ? "Sign in" : "Create an account"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Calm Local-First Escape Hatch below the card */}
        <div
          className={`mt-4 w-full ${screenMode === "register" ? "max-w-[492px]" : "max-w-[432px]"}`}
        >
          <button
            type="button"
            onClick={onContinueLocal}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#e2e5e9] bg-white/90 px-4 py-2.5 text-left transition hover:border-[#2563eb]/40 hover:bg-white"
          >
            <span className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#eff6ff] text-[#2563eb]">
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-xs font-semibold text-[#111317]">
                  Continue in Local-First Mode (127.0.0.1)
                </span>
                <span className="block text-[10.5px] text-slate-500">
                  Run 50 Hz Pulse &amp; 500 Hz Forge offline — no cloud account required.
                </span>
              </span>
            </span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          </button>
        </div>
      </main>

      {/* Clean Precision Footer Strip */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e5e9] bg-white/90 px-5 py-3 font-mono text-[10px] text-slate-500 sm:px-8">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          HIYELX Pulse 50 Hz · HIYELX Forge 500 Hz · PolicyShield Local Safety
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Lock className="h-3 w-3 text-slate-400" aria-hidden="true" />
          {controlPlane.configured ? "Supabase Auth + RLS" : "OIDC PKCE Ready"}
        </span>
      </footer>
    </section>
  );
}
