import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cleanStaffCode, STAFF_CODE, STAFF_ID, staffCodeProblem } from "@/lib/canteen-staff";
import { changeStaffCode, loginCanteenStaff } from "@/lib/staff.functions";

function CodeField({ id, label, value, onChange, autoComplete, hidden }: { id: string; label: string; value: string; onChange: (value: string) => void; autoComplete: string; hidden?: boolean }) {
  const [shown, setShown] = useState(!hidden);
  return (
    <div className="co-code-field">
      <label htmlFor={id}>{label}</label>
      <span><input id={id} required maxLength={7} value={value} type={shown ? "text" : "password"} placeholder="ABC1234" autoComplete={autoComplete} autoCapitalize="characters" autoCorrect="off" spellCheck={false} data-no-draft onChange={(event) => onChange(cleanStaffCode(event.target.value))} />
        {hidden && <button type="button" aria-label={shown ? "Hide code" : "Show code"} aria-pressed={shown} onClick={() => setShown((now) => !now)}>{shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}</button>}</span>
    </div>
  );
}

/** Only the canteen owner can give a new code, so someone who left the job can't get back in. */
function ForgotCode() {
  return <details className="co-staff-forgot"><summary>Forgot your code?</summary><p>Ask your canteen owner to open Staff Management and choose Reset code. A new temporary code is emailed to you. Log in with it, then choose your own code.</p></details>;
}

/** Canteen Staff Login. `onSignedIn` gets the code just used, so a new worker need not type the temporary code again. */
export function StaffLoginForm({ message = "", onSignedIn }: { message?: string; onSignedIn: (code: string) => void }) {
  const login = useServerFn(loginCanteenStaff);
  const [staffCode, setStaffCode] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState(message);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!STAFF_ID.test(staffCode)) return setError("Enter your 7-character Staff ID.");
    if (!STAFF_CODE.test(code)) return setError("Enter your 7-character Staff Password Code.");
    setBusy(true);
    setError("");
    try {
      const session = await login({ data: { staffCode, code } });
      const { error: authError } = await supabase.auth.setSession({ access_token: session.accessToken, refresh_token: session.refreshToken });
      if (authError) throw new Error("Could not log you in. Please try again.");
      onSignedIn(code);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not log you in. Please try again.");
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="co-staff-login">
      <CodeField id="staff-login-id" label="Staff ID (7 characters)" value={staffCode} onChange={setStaffCode} autoComplete="username" />
      <CodeField id="staff-login-code" label="Staff Password Code (7 characters)" value={code} onChange={setCode} autoComplete="current-password" hidden />
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy} className="co-primary">{busy ? "Verifying…" : "Log in as staff"}</button>
      <ForgotCode />
      <p className="co-staff-hint">Your canteen owner creates your login. It is emailed to you.</p>
    </form>
  );
}

/** Needed at first login, and used again from the staff menu. */
export function StaffCodeForm({ current: known = "", staffCode, first, onDone, onCancel }: { current?: string; staffCode: string; first: boolean; onDone: () => void; onCancel: () => void }) {
  const change = useServerFn(changeStaffCode);
  const [current, setCurrent] = useState(known);
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = !STAFF_CODE.test(current) ? "Enter your current 7-character Password Code." : staffCodeProblem(next, staffCode)
      ?? (next === current ? "Choose a code that is different from the current one." : next !== again ? "The two new codes are not the same." : null);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try { await change({ data: { current, next } }); onDone(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save your new Password Code. Please try again."); setBusy(false); }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="co-staff-login">
      {!known && <CodeField id="staff-code-current" label={first ? "Temporary Password Code" : "Current Password Code"} value={current} onChange={setCurrent} autoComplete="current-password" hidden />}
      {!known && !first && <ForgotCode />}
      <CodeField id="staff-code-new" label="New Password Code" value={next} onChange={setNext} autoComplete="new-password" hidden />
      <CodeField id="staff-code-again" label="New Password Code again" value={again} onChange={setAgain} autoComplete="new-password" hidden />
      <p className="co-staff-hint">7 characters with letters and numbers. Remember it: you need it at every login.</p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy} className="co-primary">{busy ? "Saving…" : "Save new code"}</button>
      <button type="button" disabled={busy} className="co-secondary" onClick={onCancel}>{first ? "Log out" : "Cancel"}</button>
    </form>
  );
}
