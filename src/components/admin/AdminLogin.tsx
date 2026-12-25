import { useEffect, useState } from "react";
import { ChevronLeft, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AuthFrame } from "@/components/foodexa/UserKit";
import { SecondStep, secondStepNeeded } from "@/components/admin/SecondStep";

const RESET_REDIRECT_URL = "https://hungryz.in/reset-password";
const NO_ACCESS = "Your password is correct, but this account does not have the Admin role yet. Run the admin role SQL in Supabase, then log in again.";

function signInMessage(error: { code?: string | undefined; status?: number | undefined; message: string }) {
  if (error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message)) return "Wrong email or password.";
  if (error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message)) return "Confirm this email address first, then sign in.";
  if (error.status === 429) return "Too many attempts. Please wait a few minutes and try again.";
  return "Sign-in is unavailable right now. Please try again.";
}

/** Whether this account has the admin role. It opens nothing: every admin page and action asks the database again, with the second step. */
export async function ownAdminRole(userId: string) {
  const { data, error } = await supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").limit(1);
  return { isAdmin: !!data?.length, error };
}

/** Signs in with Supabase Authentication; only accounts holding the database admin role get through. */
export function AdminLogin({ onDone, initialError = "", stepNeeded = null }: { onDone: () => Promise<void>; initialError?: string; /** Already signed in with the password, but the authenticator app is still to be used or set up. */ stepNeeded?: "code" | "setup" | null }) {
  const [step, setStep] = useState<"code" | "setup" | null>(stepNeeded);
  const [mode, setMode] = useState<"login" | "reset">("login");
  const [err, setErr] = useState(initialError);
  const [rejected, setRejected] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => setErr(initialError), [initialError]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!email || (mode === "login" && !password)) return setErr(mode === "login" ? "Enter your admin email and password." : "Enter your admin email.");
    setErr("");
    setRejected(false);
    setBusy(true);
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: RESET_REDIRECT_URL });
        if (error) throw new Error(error.status === 429 ? "Too many attempts. Please wait a few minutes and try again." : "We couldn't send the reset email right now. Please try again later.");
        setSent(true);
        return;
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setRejected(true);
        throw new Error(signInMessage(error));
      }
      // The database answers "not an admin" until the authenticator's code is given too, so the own role is read instead.
      const next = await secondStepNeeded();
      if (next === "code") return setStep("code");
      const { isAdmin, error: roleError } = await ownAdminRole(data.user.id);
      if (roleError || !isAdmin) {
        // Don't leave a non-admin signed in from the admin page.
        await supabase.auth.signOut({ scope: "local" });
        throw new Error(roleError ? "Could not verify your Admin role in Supabase. Please try again." : NO_ACCESS);
      }
      if (next === "setup") return setStep("setup");
      await onDone();
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Sign-in is unavailable right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const switchTo = (next: "login" | "reset") => { setMode(next); setErr(""); setRejected(false); setSent(false); };
  const login = mode === "login";
  if (step) return <SecondStep key={step} step={step} onDone={onDone} onCancel={() => { setStep(null); setErr(""); void supabase.auth.signOut({ scope: "local" }); }} />;
  return (
    <AuthFrame
      headline={["Admin", "Access"]}
      back={login
        ? <a href="/" aria-label="Back to HUNGRY Z" className="oz-round is-glass"><ChevronLeft aria-hidden="true" /></a>
        : <button type="button" onClick={() => switchTo("login")} aria-label="Back to admin login" className="oz-round is-glass"><ChevronLeft aria-hidden="true" /></button>}
    >
      <h1 className="fx-auth-title">{login ? "Admin Login" : "Reset your password"}</h1>
      <p className="fx-auth-sub">{login ? "Manage canteens, refunds and coupons." : "We'll email you a link to set a new password."}</p>
      <form onSubmit={submit} className="fx-form" noValidate>
        <div className="fx-field">
          <Mail className="fx-field-icon" aria-hidden="true" />
          <input name="email" type="email" placeholder="Admin email" aria-label="Admin Email" aria-invalid={rejected ? true : undefined} autoComplete="username" className="fx-field-input" />
        </div>
        {login && (
          <div className="fx-field">
            <Lock className="fx-field-icon" aria-hidden="true" />
            <input name="password" type={showPassword ? "text" : "password"} placeholder="Password" aria-label="Admin Password" aria-invalid={rejected ? true : undefined} autoComplete="current-password" data-no-draft className="fx-field-input" />
            <button type="button" onClick={() => setShowPassword((shown) => !shown)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="fx-field-eye">
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        )}
        {err && <p role="alert" className="rd-form-error">{err}</p>}
        {sent && <p role="status" className="rd-notice">If an account exists for that email, we've sent a password reset link.</p>}
        <button disabled={busy || sent} className="rd-btn w-full">{login ? (busy ? "Verifying…" : "Login") : (busy ? "Sending…" : "Send reset link")}</button>
        {login && <button type="button" className="fx-forgot" onClick={() => switchTo("reset")}>Forgot password?</button>}
      </form>
    </AuthFrame>
  );
}
