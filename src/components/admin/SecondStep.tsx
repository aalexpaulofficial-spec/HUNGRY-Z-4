import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ShieldCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { supabase } from "@/integrations/supabase/client";
import { AuthFrame } from "@/components/foodexa/UserKit";

/** What this login still needs: the app's 6 digits, a first set-up, or nothing. */
export async function secondStepNeeded(): Promise<"code" | "setup" | null> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw new Error("Could not check your two-step login. Please try again.");
  if (data.currentLevel === "aal2") return null;
  return data.nextLevel === "aal2" ? "code" : "setup";
}

/** Checks the 6 digits. The answer is an error text, or empty when they are right. */
export async function checkAuthenticatorCode(code: string, factorId?: string): Promise<string> {
  let id = factorId;
  if (!id) {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) return "Could not check your code right now. Please try again.";
    id = data.totp[0]?.id;
    if (!id) return "No authenticator app is set up for this account.";
  }
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id, code });
  if (!error) return "";
  if (error.status === 429) return "Too many attempts. Please wait a few minutes and try again.";
  return error.code === "mfa_verification_failed" || error.code === "mfa_challenge_expired" || /invalid/i.test(error.message)
    ? "Wrong code. Type the newest 6 digits from your app." : "Could not check your code right now. Please try again.";
}

type Setup = { id: string; uri: string; secret: string };

/** The second step of the admin login: 6 digits from an authenticator app, or connecting that app the first time. */
export function SecondStep({ step, onDone, onCancel }: { step: "code" | "setup"; onDone: () => Promise<void>; onCancel: () => void }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const asked = useRef(-1);
  const first = step === "setup";

  useEffect(() => {
    if (!first || asked.current === attempt) return;
    asked.current = attempt;
    setUnavailable(false);
    void (async () => {
      try {
        // A set-up that was started before and never finished is thrown away.
        const { data: old } = await supabase.auth.mfa.listFactors();
        for (const factor of old?.all ?? []) if (factor.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
        const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "HUNGRY Z", friendlyName: "HUNGRY Z Admin" });
        if (error) throw error;
        setSetup({ id: data.id, uri: data.totp.uri, secret: data.totp.secret });
      } catch { setUnavailable(true); }
    })();
  }, [first, attempt]);

  async function run(action: () => Promise<string>) {
    setErr("");
    setBusy(true);
    try { setErr(await action()); }
    catch (cause) { setErr(cause instanceof Error ? cause.message : "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (code.length !== 6) return setErr("Enter the 6 digits from your app.");
    void run(async () => {
      const problem = await checkAuthenticatorCode(code, first ? setup?.id : undefined);
      if (problem) setCode(""); else await onDone();
      return problem;
    });
  }

  return (
    <AuthFrame headline={["Admin", "Access"]} back={<button type="button" onClick={onCancel} aria-label="Back to admin login" className="oz-round is-glass"><ChevronLeft aria-hidden="true" /></button>}>
      <h1 className="fx-auth-title">{first ? "Protect your login" : "Enter your code"}</h1>
      <p className="fx-auth-sub">{first ? "Every admin login needs a code from your phone. Even if someone learns your password, they can't get in without it." : "Open your authenticator app and type the 6 digits for HUNGRY Z."}</p>
      <form onSubmit={submit} className="fx-form" noValidate>
        {first && setup && <>
          <ol className="ad-2fa-steps">
            <li>Install an authenticator app on your phone, for example Google Authenticator.</li>
            <li>In the app, add an account and scan this code.</li>
            <li>Type the 6 digits the app shows.</li>
          </ol>
          <div className="ad-2fa-qr"><QRCodeSVG value={setup.uri} size={176} marginSize={2} level="M" title="Authenticator QR code" /></div>
          <p className="ad-2fa-key"><span>Can't scan? Type this key in the app:</span><b data-no-translate>{setup.secret}</b></p>
        </>}
        {first && !setup && <p role="status" className="rd-notice">{unavailable ? "Two-step login can't be set up right now. Check your internet connection and try again." : "Preparing your code…"}</p>}
        {(!first || setup) && (
          <div className="fx-field">
            <ShieldCheck className="fx-field-icon" aria-hidden="true" />
            <input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" aria-label="6-digit code" autoFocus={!first} data-no-draft className="fx-field-input" />
          </div>
        )}
        {err && <p role="alert" className="rd-form-error">{err}</p>}
        {(!first || setup) && <button disabled={busy} className="rd-btn w-full">{busy ? "Checking…" : first ? "Turn on two-step login" : "Continue"}</button>}
        {first && unavailable && <button type="button" className="rd-btn w-full" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
        {!first && <p className="fx-note text-center">Lost your phone? Remove this account's authenticator in Supabase, under Authentication, then log in again.</p>}
      </form>
    </AuthFrame>
  );
}
