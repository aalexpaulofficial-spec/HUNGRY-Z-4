import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { loginSchema, signupSchema, roles, type Role } from "@/lib/access";
import { cn } from "@/lib/utils";
import { useServerFn } from "@tanstack/react-start";
import { ensureWelcomeEmail, sendRegistrationConfirmation } from "@/lib/hungry.functions";
import { backendConfigured } from "@/lib/backend-config";
import { SetupNotice } from "@/components/SetupNotice";
import { ArrowUpRight, Check, ChevronLeft, Eye, EyeOff } from "lucide-react";
import { BackButton, useBackNavigationEnabled, useBackStep } from "@/lib/back-nav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SocialIconLinks } from "@/components/foodexa/SocialIconLinks";
import { readStoredDashboardLanguage, translateDashboardText } from "@/lib/dashboard-language";
import { LegalDialog } from "@/components/foodexa/LegalDialog";
import { privacyPolicy, termsConditions } from "@/content/legal";
import { markStudentIntroCompleted } from "@/components/foodexa/MobileAppIntro";

// Welcome artwork: free-to-use Unsplash photos (Unsplash License), served from Unsplash's image CDN.
const WELCOME_PHOTO = "https://images.unsplash.com/photo-1742281258189-3b933879867a?w=900&h=1100&fit=crop&q=80";
const WELCOME_CARD_A = "https://images.unsplash.com/photo-1694849789325-914b71ab4075?w=240&h=240&fit=crop&q=80";
const WELCOME_CARD_B = "https://images.unsplash.com/photo-1678569187178-eab3ece6f778?w=240&h=240&fit=crop&q=80";

export const PASSWORD_RESET_REDIRECT_URL = "https://hungryz.in/reset-password";

export const Route = createFileRoute("/auth")({
  validateSearch: z.object({ mode: z.enum(["login", "signup"]).optional(), orderId: z.string().uuid().optional() }),
  head: () => ({
    meta: [
      { title: "Sign in to HUNGRY Z — Campus Food Ordering" },
      { name: "description", content: "Create your HUNGRY Z account as a student, faculty member or guest, or log in." },
      { property: "og:title", content: "Sign in to HUNGRY Z" },
      { property: "og:description", content: "Create your HUNGRY Z account or log in to order campus food." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "manifest", href: "/manifest-student.webmanifest" }, { rel: "icon", href: "/HUNGRY%20Z%20Q%20LOGO.png", type: "image/png" }],
  }),
  component: AuthPage,
});

const field =
  "w-full rounded-full border border-input bg-card px-5 py-3.5 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none transition focus:border-primary focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_20%,transparent)]";

function AuthPage() {
  const { mode: initial, orderId } = Route.useSearch();
  const [mode, setMode] = useState<"welcome" | "login" | "signup">(initial ?? "welcome");
  const [language, setLanguage] = useState<"en" | "hi" | "kn">("en");
  const standaloneApp = !useBackNavigationEnabled();
  const navigate = useNavigate();
  const t = (value: string) => translateDashboardText(value, language);
  useBackStep(mode !== "welcome", () => setMode("welcome"));

  useEffect(() => {
    setLanguage(readStoredDashboardLanguage());
    const updateLanguage = () => setLanguage(readStoredDashboardLanguage());
    window.addEventListener("storage", updateLanguage);
    return () => window.removeEventListener("storage", updateLanguage);
  }, []);

  useEffect(() => {
    setMode(initial ?? "welcome");
  }, [initial]);

  useEffect(() => {
    if (!backendConfigured) return;
    let active = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (active && !error && data.session?.user) navigate({ to: "/app", search: orderId ? { orderId } : {}, replace: true });
    }).catch(() => {
      // Leave the auth screen usable when the saved session cannot be read.
    });
    return () => { active = false; };
  }, [navigate, orderId]);

  if (!backendConfigured) return <SetupNotice />;

  const welcome = mode === "welcome";
  const homeLink = standaloneApp
    ? <span className="hz-auth-brand" aria-label="HUNGRY Z"><img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="" /></span>
    : <a href="/" className="hz-auth-brand" aria-label="HUNGRY Z home"><img src="/HUNGRY%20Z%20Q%20LOGO.png" alt="" /></a>;

  const backButton = !standaloneApp
    ? <BackButton inline />
    : <button type="button" onClick={() => setMode("welcome")} aria-label="Back" className="hz-auth-round"><ChevronLeft className="h-5 w-5" /></button>;

  return (
    <div className={cn("hz-auth-rd min-h-screen overflow-x-hidden", welcome && "is-welcome")}>
      <div className="hz-auth-shell">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={welcome ? "welcome" : "form"} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.25 }}>
            {welcome ? (
              <>
                <section className="hz-ob-hero" aria-label="HUNGRY Z">
                  <img className="hz-ob-photo" src={WELCOME_PHOTO} alt="" />
                  <div className="hz-ob-bar">
                    <span className="hz-ob-bar-start">{!standaloneApp && <BackButton inline />}{homeLink}</span>
                    <ThemeToggle className="hz-auth-round" />
                  </div>
                  <span className="hz-ob-dot is-a" aria-hidden="true" />
                  <span className="hz-ob-dot is-b" aria-hidden="true" />
                  <span className="hz-ob-dot is-c" aria-hidden="true" />
                  <div className="hz-ob-card is-mint" aria-hidden="true">
                    <div className="hz-ob-card-top"><img src={WELCOME_CARD_A} alt="" /><span className="hz-ob-arrow"><ArrowUpRight /></span></div>
                    <p className="hz-ob-card-title">{t("No Queues")}</p>
                    <p className="hz-ob-card-sub">{t("Order ahead from your campus canteen")}</p>
                  </div>
                  <div className="hz-ob-card is-white" aria-hidden="true">
                    <div className="hz-ob-card-top"><img src={WELCOME_CARD_B} alt="" /><span className="hz-ob-arrow is-lilac"><ArrowUpRight /></span></div>
                    <p className="hz-ob-card-title">{t("Pickup Code")}</p>
                    <p className="hz-ob-card-sub">{t("Collect at your counter, hot and fresh")}</p>
                  </div>
                </section>
                <div className="hz-ob-copy">
                  <h1 className="hz-ob-title">{t("No Queues.")}<br />{t("Save Time.")}<br />{t("Save Food.")}</h1>
                  <p className="hz-ob-sub">{t("Order from your campus canteen, follow the live countdown and collect with your pickup code.")}</p>
                  <button type="button" onClick={() => setMode("signup")} className="hz-ob-start">
                    <span>{t("Get Started")}</span>
                    <span className="hz-ob-start-icon" aria-hidden="true"><ArrowUpRight /></span>
                  </button>
                  <p className="hz-auth-switch">{t("Already have an account?")} <button type="button" onClick={() => setMode("login")}>{t("Log in")}</button></p>
                </div>
              </>
            ) : (
              <>
                <header className="hz-form-bar">
                  {backButton}
                  <p className="hz-form-bar-title">{mode === "login" ? t("Sign In") : t("Create Account")}</p>
                  <ThemeToggle className="hz-auth-round" />
                </header>
                <div className="hz-form-hero" aria-hidden="true">
                  <span className="hz-form-plate"><img src={WELCOME_CARD_A} alt="" /></span>
                </div>
                <div className="hz-form-strip">
                  <span>{mode === "login" ? t("Campus canteen ordering") : t("Student · Faculty · Guest")}</span>
                  <strong>HUNGRY Z</strong>
                </div>
                <div className="hz-auth-body">
                  <h2 className="hz-auth-title">{mode === "login" ? t("Welcome Back") : t("Create Account")}</h2>
                  <p className="hz-auth-sub mb-6">{mode === "login" ? t("Log in to order from your campus canteen.") : t("Join HUNGRY Z as a student, faculty member or guest.")}</p>
                  {mode === "signup" ? <SignupForm orderId={orderId} language={language} onDone={() => setMode("login")} /> : <LoginForm orderId={orderId} language={language} />}
                  <p className="hz-auth-switch">
                    {mode === "login"
                      ? <>{t("New here?")} <button type="button" onClick={() => setMode("signup")}>{t("Sign Up")}</button></>
                      : <>{t("Already have an account?")} <button type="button" onClick={() => setMode("login")}>{t("Log in")}</button></>}
                  </p>
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function ErrorText({ msg }: { msg?: string | undefined }) {
  return msg ? <p className="mt-1.5 text-xs text-primary-bright">{msg}</p> : null;
}

export function SignupForm({ onDone, orderId, language }: { onDone: () => void; orderId?: string; language: "en" | "hi" | "kn" }) {
  const t = (value: string) => translateDashboardText(value, language);
  const [role, setRole] = useState<Role>("student");
  const [errors, setErrors] = useState<Partial<Record<"fullName"|"registrationNumber"|"email"|"password"|"accessCode"|"role"|"acceptedTerms", string>>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ email: string; confirmationSent?: boolean } | null>(null);
  const [formError, setFormError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [legalPage, setLegalPage] = useState<"privacy" | "terms" | null>(null);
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
    if (signed.session) await welcome().catch(() => {});
    setBusy(false);
    await supabase.auth.signOut({ scope: "local" });
    setSent({ email: v.email, confirmationSent });
  }

  if (sent)
    return (
      <div className="py-6 text-center">
        <span className="hz-auth-done" aria-hidden="true"><Check className="h-8 w-8" strokeWidth={2.5} /></span>
        <div className="mt-4 text-2xl font-bold tracking-tight">Account created</div>
        {sent.confirmationSent === true ? (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            Thank you for registering with HUNGRY Z! A confirmation email has been sent to your registered email address. Please check your Inbox. If you cannot find it, kindly check your Spam or Junk folder.
          </p>
        ) : sent.confirmationSent === false ? (
          <p role="status" className="mt-3 text-sm text-[#c54910]">
            Your account was created successfully, but delivery of the confirmation email could not be confirmed. Please check your email later or contact HUNGRY Z support.
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            {t("Log in with")} <span className="text-foreground">{sent.email}</span> {t("and your password to continue.")}
          </p>
        )}
        <button onClick={onDone} className="hz-auth-btn mt-6">
          {t("Go to Login")}
        </button>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <GoogleAuthButton orderId={orderId} language={language} onLegal={setLegalPage} />
      <div>
        <label className="mb-2 block text-sm font-medium text-foreground">{t("I am a")}</label>
        <div className="grid grid-cols-3 gap-2">
          {roles.map((r) => (
            <button
              type="button"
              key={r}
              onClick={() => setRole(r)}
              className={cn(
                "rounded-full border py-2.5 text-sm font-medium capitalize transition",
                role === r ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-muted-foreground hover:border-primary/50",
              )}
            >
              {t(r)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <input name="fullName" placeholder={t("Full name")} className={field} autoComplete="name" />
        <ErrorText msg={errors.fullName} />
      </div>
      <div>
        <input
          name="registrationNumber"
          placeholder={t(role === "guest" ? "Registration number (optional)" : "Registration number")}
          className={field}
        />
        <ErrorText msg={errors.registrationNumber} />
      </div>
      <div>
        <input name="email" type="email" placeholder={t("Email")} className={field} autoComplete="email" />
        <ErrorText msg={errors.email} />
      </div>
      <div>
        <div className="relative">
          <input name="password" type={showPassword ? "text" : "password"} placeholder={t("Password (8+ characters)")} className={`${field} pr-12`} autoComplete="new-password" />
          <button type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
            {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>
        <ErrorText msg={errors.password} />
      </div>
      {formError && <p className="text-sm text-primary-bright">{t(formError)}</p>}
      <button disabled={busy || !acceptedTerms} className="hz-auth-btn disabled:opacity-60">
          {busy ? t("Creating account…") : t("Create Account")}
      </button>
      <label className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
        <input name="acceptedTerms" type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.currentTarget.checked)} className="mt-1 h-4 w-4 accent-primary" />
        <span>
          I agree to the{" "}
          <button type="button" onClick={() => setLegalPage("privacy")} className="text-primary-bright underline underline-offset-2">Privacy Policy</button>
          {" and "}
          <button type="button" onClick={() => setLegalPage("terms")} className="text-primary-bright underline underline-offset-2">Terms &amp; Conditions</button>.
        </span>
      </label>
      {!acceptedTerms && <p className="-mt-2 text-xs text-muted-foreground">Please agree to continue.</p>}
      <ErrorText msg={errors.acceptedTerms} />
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
function GoogleAuthButton({ orderId, language, onLegal }: { orderId?: string; language: "en" | "hi" | "kn"; onLegal?: (page: "privacy" | "terms") => void }) {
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
    <div className="hz-auth-google">
      <button type="button" onClick={() => void start()} disabled={busy} className="hz-auth-btn-google disabled:opacity-60">
        <GoogleMark />
        <span>{busy ? t("Opening Google…") : t("Continue with Google")}</span>
      </button>
      {message && <p role="status" className="mt-2 text-center text-xs text-muted-foreground">{t(message)}</p>}
      {onLegal && (
        <p className="mt-2 text-center text-[11px] leading-relaxed text-muted-foreground">
          By continuing with Google, you agree to the{" "}
          <button type="button" onClick={() => onLegal("privacy")} className="text-primary-bright underline underline-offset-2">Privacy Policy</button>
          {" and "}
          <button type="button" onClick={() => onLegal("terms")} className="text-primary-bright underline underline-offset-2">Terms &amp; Conditions</button>.
        </p>
      )}
      <div className="hz-auth-or" aria-hidden="true"><span>{t("or")}</span></div>
    </div>
  );
}

export function LoginForm({ orderId, language }: { orderId?: string; language: "en" | "hi" | "kn" }) {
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
    <form onSubmit={submit} className="space-y-4" noValidate>
      <GoogleAuthButton orderId={orderId} language={language} />
      <div>
        <input name="email" type="email" placeholder={t("Email")} className={field} autoComplete="email" />
        <ErrorText msg={errors.email} />
      </div>
      <div>
        <div className="relative">
          <input name="password" type={showPassword ? "text" : "password"} placeholder={t("Password")} className={`${field} pr-12`} autoComplete="current-password" />
          <button type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
            {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>
        <ErrorText msg={errors.password} />
      </div>
      {formError && <p className="text-sm text-primary-bright">{t(formError)}</p>}
      <button disabled={busy} className="hz-auth-btn disabled:opacity-60">
        {busy ? t("Logging in…") : t("Login")}
      </button>
      <button type="button" onClick={() => setResetOpen(true)} className="-mt-1 block w-full text-center text-xs text-muted-foreground underline decoration-primary/50 underline-offset-4 transition hover:text-primary-bright">
        Forgot password?
      </button>
      <div className="border-t border-border/70 pt-4 text-center">
        <p className="mb-3 text-xs font-semibold tracking-wide text-muted-foreground">{t("Follow & Join HUNGRY Z")}</p>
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
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="forgot-password-title" className="relative w-full max-w-sm rounded-[1.75rem] border border-border bg-card p-6 shadow-[0_24px_60px_rgb(17_17_17/18%)]">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full text-xl text-muted-foreground transition hover:bg-primary/10 hover:text-foreground">×</button>
        <h2 id="forgot-password-title" className="pr-8 text-lg font-semibold">Reset your password</h2>
        {sent ? <p role="status" className="mt-4 text-sm leading-relaxed text-foreground">If an account exists for that email, we’ve sent a password reset link.</p> : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <label htmlFor="reset-email" className="block text-sm text-muted-foreground">Enter your registered email address.</label>
            <input id="reset-email" name="resetEmail" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.currentTarget.value)} className={field} />
            {error && <p role="alert" className="text-sm text-primary-bright">{error}</p>}
            <button disabled={busy} className="hz-auth-btn disabled:opacity-60">{busy ? "Sending…" : "Send reset link"}</button>
          </form>
        )}
      </section>
    </div>
  );
}
