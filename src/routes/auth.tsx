import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { loginSchema, signupSchema, roles, type Role } from "@/lib/access";
import { useServerFn } from "@tanstack/react-start";
import { ensureWelcomeEmail, sendRegistrationConfirmation } from "@/lib/hungry.functions";
import { backendConfigured } from "@/lib/backend-config";
import { SetupNotice } from "@/components/SetupNotice";
import { Check, ChevronLeft, Eye, EyeOff, IdCard, Lock, Mail, UserRound, X } from "lucide-react";
import { AuthFrame, Onboarding, TapRipple } from "@/components/foodexa/UserKit";
import { BackButton, useBackNavigationEnabled, useBackStep } from "@/lib/back-nav";
import { SocialIconLinks } from "@/components/foodexa/SocialIconLinks";
import { loadDashboardLanguage, readStoredDashboardLanguage, translateDashboardText, type DashboardLanguage } from "@/lib/dashboard-language";
import { LegalDialog } from "@/components/foodexa/LegalDialog";
import { privacyPolicy, termsConditions } from "@/content/legal";
import { markStudentIntroCompleted } from "@/components/foodexa/MobileAppIntro";

import { setLaunchCheckingSession } from "@/lib/app-launch";
import { iosSplashLinks } from "@/lib/ios-splash";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/auth", "Sign in to HUNGRY Z — Campus Food Ordering by FLAMESONE", "Create your HUNGRY Z account as a student, faculty member or guest, or log in. HUNGRY Z is a FLAMESONE product.");

export const PASSWORD_RESET_REDIRECT_URL = "https://hungryz.in/reset-password";

export const Route = createFileRoute("/auth")({
  validateSearch: z.object({ mode: z.enum(["login", "signup"]).optional(), orderId: z.string().uuid().optional() }),
  head: () => ({
    meta: seo.meta,
    links: [{ rel: "manifest", href: "/manifest-student.webmanifest" }, { rel: "icon", href: "/hungryz-logo-h.webp", type: "image/png" }, ...iosSplashLinks, seo.canonical],
  }),
  component: AuthPage,
});

const field = "fx-field-input";

function AuthPage() {
  const { mode: initial, orderId } = Route.useSearch();
  const [mode, setMode] = useState<"welcome" | "login" | "signup">(initial ?? "welcome");
  const [language, setLanguage] = useState<DashboardLanguage>("en");
  const standaloneApp = !useBackNavigationEnabled();
  const navigate = useNavigate();
  const t = (value: string) => translateDashboardText(value, language);
  const [legalPage, setLegalPage] = useState<"privacy" | "terms" | null>(null);
  useBackStep(mode !== "welcome", () => setMode("welcome"));

  useEffect(() => {
    const updateLanguage = () => {
      const chosen = readStoredDashboardLanguage();
      loadDashboardLanguage(chosen).then(() => setLanguage(chosen)).catch(() => { /* English stays on screen. */ });
    };
    updateLanguage();
    window.addEventListener("storage", updateLanguage);
    return () => window.removeEventListener("storage", updateLanguage);
  }, []);

  useEffect(() => {
    setMode(initial ?? "welcome");
  }, [initial]);

  useEffect(() => {
    if (!backendConfigured) return;
    let active = true;
    setLaunchCheckingSession(true);
    void supabase.auth.getSession().then(({ data, error }) => {
      if (active && !error && data.session?.user) navigate({ to: "/app", search: orderId ? { orderId } : {}, replace: true });
      else setLaunchCheckingSession(false);
    }).catch(() => {
      setLaunchCheckingSession(false);
      // Leave the auth screen usable when the saved session cannot be read.
    });
    return () => { active = false; setLaunchCheckingSession(false); };
  }, [navigate, orderId]);

  if (!backendConfigured) return <SetupNotice />;

  const welcome = mode === "welcome";
  const backButton = <button type="button" onClick={() => setMode("welcome")} aria-label="Back" className="oz-round is-glass"><ChevronLeft aria-hidden="true" /></button>;

  return (
    <div className="oz-page">
      <TapRipple />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={mode} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.28, ease: "easeOut" }}>
          {welcome ? (
            <Onboarding
              onStart={() => setMode("signup")}
              onLogin={() => setMode("login")}
              onPrivacy={() => setLegalPage("privacy")}
              onTerms={() => setLegalPage("terms")}
              corner={!standaloneApp ? <BackButton inline /> : undefined}
              labels={{ start: t("Get Started"), login: t("I already have an account") }}
            />
          ) : (
            <AuthFrame
              headline={mode === "login" ? ["Welcome", "Back"] : ["Join The", "Feast"]}
              back={backButton}
              foot={mode === "login"
                ? <p className="fx-auth-foot">{t("Don't have an account?")} <button type="button" onClick={() => setMode("signup")}>{t("Create Account")}</button></p>
                : <p className="fx-auth-foot">{t("Already have an account?")} <button type="button" onClick={() => setMode("login")}>{t("Sign In")}</button></p>}
            >
              <section aria-label={mode === "login" ? t("Sign In") : t("Create Account")}>
                <h1 className="fx-auth-title">{mode === "login" ? t("Log in to your account") : t("Create your account")}</h1>
                <p className="fx-auth-sub">{mode === "login" ? t("Order campus food without the queue.") : t("It takes less than a minute.")}</p>
                {mode === "signup" ? <SignupForm orderId={orderId} language={language} onDone={() => setMode("login")} /> : <LoginForm orderId={orderId} language={language} />}
              </section>
            </AuthFrame>
          )}
        </motion.div>
      </AnimatePresence>
      {legalPage && <LegalDialog design="user" legalDocument={legalPage === "privacy" ? privacyPolicy : termsConditions} onClose={() => setLegalPage(null)} />}
    </div>
  );
}

function ErrorText({ msg }: { msg?: string | undefined }) {
  return msg ? <p className="rd-form-error">{msg}</p> : null;
}

export function SignupForm({ onDone, orderId, language }: { onDone: () => void; orderId?: string; language: DashboardLanguage }) {
  const t = (value: string) => translateDashboardText(value, language);
  const [role, setRole] = useState<Role>("student");
  const [errors, setErrors] = useState<Partial<Record<"fullName"|"registrationNumber"|"email"|"password"|"accessCode"|"role"|"acceptedTerms", string>>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ email: string; confirmationSent?: boolean } | null>(null);
  const [formError, setFormError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [legalPage, setLegalPage] = useState<"privacy" | "terms" | null>(null);
  const navigate = useNavigate();
  const welcome = useServerFn(ensureWelcomeEmail);
  const registrationConfirmation = useServerFn(sendRegistrationConfirmation);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError("");
    const fd = new FormData(e.currentTarget);
    const parsed = signupSchema.safeParse({ ...Object.fromEntries(fd), role, acceptedTerms });
    if (!parsed.success) {
      const errs: Record<string, string> = {} as Record<string, string>;
      parsed.error.issues.forEach((i) => (errs[String(i.path[0])] = i.message));
      setErrors(errs as never);
      return;
    }
    setErrors({});
    const v = parsed.data;
    setBusy(true);
    const emailRedirect = new URL("/app", window.location.origin);
    if (orderId) emailRedirect.searchParams.set("orderId", orderId);
    let signupResponse: Awaited<ReturnType<typeof supabase.auth.signUp>>;
    try {
      signupResponse = await supabase.auth.signUp({
        email: v.email,
        password: v.password,
        options: {
          emailRedirectTo: emailRedirect.toString(),
          data: {
            role: v.role,
            full_name: v.fullName,
            registration_number: v.registrationNumber,
            accepted_terms: true,
            terms_version: "2026-11-19-ai-15-order",
          },
        },
      });
    } catch {
      setBusy(false);
      return setFormError("We couldn't connect to HUNGRY Z. Check your connection and try again.");
    }
    const { data: signed, error } = signupResponse;
    if (error) {
      setBusy(false);
      return setFormError(error.message);
    }
    if (signed.user?.id) markStudentIntroCompleted();
    // The profile is created by the auth.users trigger. Send a registration receipt
    // only after Supabase has accepted the account creation.
    let confirmationSent: boolean | undefined;
    if ((v.role === "student" || v.role === "faculty" || v.role === "guest") && signed.user?.id) {
      try {
        const result = await registrationConfirmation({ data: { userId: signed.user.id } });
        confirmationSent = result.sent;
      } catch {
        confirmationSent = false;
      }
    } else if (v.role === "student" || v.role === "faculty" || v.role === "guest") {
      confirmationSent = false;
    }
    // The existing welcome email remains tied to the first authenticated session.
    if (signed.session) {
      await welcome().catch(() => {});
      // Already signed in: the app opens, with no second login.
      navigate({ to: "/app", search: orderId ? { orderId } : {}, replace: true });
      return;
    }
    setBusy(false);
    setSent({ email: v.email, confirmationSent });
  }

  if (sent)
    return (
      <div className="fx-sent">
        <span className="fx-sent-icon" aria-hidden="true"><Check strokeWidth={2.4} /></span>
        <div className="fx-auth-title">Account created</div>
        {sent.confirmationSent === true ? (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            Thank you for registering with HUNGRY Z! A confirmation email has been sent to your registered email address. Please check your Inbox. If you cannot find it, kindly check your Spam or Junk folder.
          </p>
        ) : sent.confirmationSent === false ? (
          <p role="status" className="mt-3 text-sm text-primary-bright">
            Your account was created successfully, but delivery of the confirmation email could not be confirmed. Please check your email later or contact HUNGRY Z support.
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            {t("Log in with")} <span className="text-foreground">{sent.email}</span> {t("and your password to continue.")}
          </p>
        )}
        <button onClick={onDone} className="rd-btn mt-6 w-full">
          {t("Go to Login")}
        </button>
      </div>
    );

  return (
    <form onSubmit={submit} className="fx-form" noValidate>
      <div role="group" aria-label={t("I am a")}>
        <span className="fx-label">{t("I am a")}</span>
        <div className="rd-segment">
          {roles.map((r) => (
            <button type="button" key={r} aria-pressed={role === r} onClick={() => setRole(r)}>
              {t(r)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="fx-field"><UserRound className="fx-field-icon" aria-hidden="true" /><input name="fullName" aria-invalid={errors.fullName ? true : undefined} aria-label={t("Full name")} placeholder={t("Full name")} className={field} autoComplete="name" /></div>
        <ErrorText msg={errors.fullName} />
      </div>
      <div>
        <div className="fx-field"><IdCard className="fx-field-icon" aria-hidden="true" /><input
          name="registrationNumber" aria-invalid={errors.registrationNumber ? true : undefined}
          aria-label={t(role === "guest" ? "Registration number (optional)" : "Registration number")}
          placeholder={t(role === "guest" ? "Registration number (optional)" : "Registration number")}
          className={field}
        /></div>
        <ErrorText msg={errors.registrationNumber} />
      </div>
      <div>
        <div className="fx-field"><Mail className="fx-field-icon" aria-hidden="true" /><input name="email" aria-invalid={errors.email ? true : undefined} type="email" aria-label={t("Email")} placeholder={t("Email")} className={field} autoComplete="email" /></div>
        <ErrorText msg={errors.email} />
      </div>
      <div>
        <div className="fx-field">
          <Lock className="fx-field-icon" aria-hidden="true" />
          <input name="password" aria-invalid={errors.password ? true : undefined} type={showPassword ? "text" : "password"} aria-label={t("Password")} placeholder={t("Password (8+ characters)")} className={field} autoComplete="new-password" />
          <button type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="fx-field-eye">
            {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>
        <ErrorText msg={errors.password} />
      </div>
      <label className="fx-terms">
        <input name="acceptedTerms" type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.currentTarget.checked)} />
        <span>
          I agree to the{" "}
          <button type="button" onClick={() => setLegalPage("privacy")}>Privacy Policy</button>
          {" and "}
          <button type="button" onClick={() => setLegalPage("terms")}>Terms &amp; Conditions</button>.
        </span>
      </label>
      {!acceptedTerms && <p className="fx-note">Please agree to continue.</p>}
      <ErrorText msg={errors.acceptedTerms} />
      {formError && <p className="rd-form-error">{t(formError)}</p>}
      <button disabled={busy || !acceptedTerms} className="rd-btn w-full">
        {busy ? t("Creating account…") : t("Create Account")}
      </button>
      <GoogleAuthButton orderId={orderId} language={language} onLegal={setLegalPage} />
      {legalPage && <LegalDialog design="user" legalDocument={legalPage === "privacy" ? privacyPolicy : termsConditions} onClose={() => setLegalPage(null)} />}
    </form>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="h-5 w-5 shrink-0">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Google sign-in through Supabase Auth. It only works once Google is enabled as a provider in Supabase. */
function GoogleAuthButton({ orderId, language, onLegal }: { orderId?: string; language: DashboardLanguage; onLegal?: (page: "privacy" | "terms") => void }) {
  const t = (text: string) => translateDashboardText(text, language);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function start() {
    setMessage("");
    setBusy(true);
    const redirectTo = new URL("/app", window.location.origin);
    if (orderId) redirectTo.searchParams.set("orderId", orderId);
    try {
      const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo.toString() } });
      if (error) {
        setBusy(false);
        setMessage(/provider is not enabled|unsupported provider/i.test(error.message)
          ? "Google sign-in is being set up. Please use your email for now."
          : "Google sign-in couldn't start. Please try again or use your email.");
      }
    } catch {
      setBusy(false);
      setMessage("We couldn't connect to HUNGRY Z. Check your connection and try again.");
    }
  }
  return (
    <div className="fx-google-wrap">
      <div className="fx-or" aria-hidden="true"><span>{t("or continue with")}</span></div>
      <button type="button" onClick={() => void start()} disabled={busy} className="fx-google">
        <GoogleMark />
        <span>{busy ? t("Opening Google…") : t("Continue with Google")}</span>
      </button>
      {message && <p role="status" className="fx-note text-center">{t(message)}</p>}
      {onLegal && (
        <p className="fx-fine">
          By continuing with Google, you agree to the{" "}
          <button type="button" onClick={() => onLegal("privacy")}>Privacy Policy</button>
          {" and "}
          <button type="button" onClick={() => onLegal("terms")}>Terms &amp; Conditions</button>.
        </p>
      )}
    </div>
  );
}

export function LoginForm({ orderId, language }: { orderId?: string; language: DashboardLanguage }) {
  const navigate = useNavigate();
  const [errors, setErrors] = useState<Partial<Record<"fullName"|"registrationNumber"|"email"|"password"|"accessCode"|"role", string>>>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const t = (value: string) => translateDashboardText(value, language);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError("");
    const parsed = loginSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) {
      const errs: Record<string, string> = {} as Record<string, string>;
      parsed.error.issues.forEach((i) => (errs[String(i.path[0])] = i.message));
      return setErrors(errs as never);
    }
    setErrors({});
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword(parsed.data);
      if (error) return setFormError(error.message === "Email not confirmed" ? "Please confirm your email first." : "Wrong email or password.");
      markStudentIntroCompleted();
      navigate({ to: "/app", search: orderId ? { orderId } : {}, replace: true });
    } catch {
      setFormError("We couldn't connect to HUNGRY Z. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <form onSubmit={submit} className="fx-form" noValidate>
      <div>
        <label htmlFor="login-email" className="sr-only">{t("Email")}</label>
        <div className="fx-field">
          <Mail className="fx-field-icon" aria-hidden="true" />
          <input id="login-email" name="email" aria-invalid={errors.email ? true : undefined} type="email" placeholder={t("Email address")} className={field} autoComplete="email" />
        </div>
        <ErrorText msg={errors.email} />
      </div>
      <div>
        <label htmlFor="login-password" className="sr-only">{t("Password")}</label>
        <div className="fx-field">
          <Lock className="fx-field-icon" aria-hidden="true" />
          <input id="login-password" name="password" aria-invalid={errors.password ? true : undefined} type={showPassword ? "text" : "password"} placeholder={t("Password")} className={field} autoComplete="current-password" />
          <button type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="fx-field-eye">
            {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>
        <ErrorText msg={errors.password} />
      </div>
      {formError && <p className="rd-form-error">{t(formError)}</p>}
      <button disabled={busy} className="rd-btn w-full">
        {busy ? t("Signing in…") : t("Sign In")}
      </button>
      <button type="button" className="fx-forgot" onClick={() => setResetOpen(true)}>{t("Forgot password?")}</button>
      <GoogleAuthButton orderId={orderId} language={language} />
      <div className="fx-social">
        <p>{t("Subscribe on YouTube")}</p>
        <SocialIconLinks />
      </div>
    </form>
    {resetOpen && <ForgotPasswordDialog initialEmail="" onClose={() => setResetOpen(false)} />}
    </>
  );
}

function ForgotPasswordDialog({ initialEmail, onClose }: { initialEmail: string; onClose: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const parsed = z.string().trim().email("Enter a valid email address.").safeParse(email);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Enter a valid email address.");
    setBusy(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo: PASSWORD_RESET_REDIRECT_URL });
      if (resetError) return setError("We couldn't send the reset email right now. Please try again later.");
      setSent(true);
    } catch {
      setError("We couldn't send the reset email right now. Please try again later.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hz-rd-portal oz-modal fixed inset-0 z-[110] flex items-center justify-center p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="forgot-password-title" className="rd-dialog relative w-full max-w-sm p-6">
        <button type="button" onClick={onClose} aria-label="Close" className="oz-x absolute right-4 top-4"><X aria-hidden="true" /></button>
        <h2 id="forgot-password-title" className="pr-8 text-lg font-semibold">Reset your password</h2>
        {sent ? <p role="status" className="mt-4 text-sm leading-relaxed text-foreground">If an account exists for that email, we’ve sent a password reset link.</p> : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <label htmlFor="reset-email" className="block text-sm text-muted-foreground">Enter your registered email address.</label>
            <input id="reset-email" name="resetEmail" aria-invalid={error ? true : undefined} type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.currentTarget.value)} className="rd-input" />
            {error && <p role="alert" className="rd-form-error">{error}</p>}
            <button disabled={busy} className="rd-btn w-full">{busy ? "Sending…" : "Send reset link"}</button>
          </form>
        )}
      </section>
    </div>
  );
}
