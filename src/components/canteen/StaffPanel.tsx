import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Ban, Banknote, Check, ChevronDown, Copy, History, KeyRound, Mail, Pencil, Power, Store, UserPlus, Users, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { STAFF_ACTIONS, STAFF_STATUS_LABELS, counterKey, sameCounter, type StaffAccount, type StaffActivity, type StaffCollection, type StaffStatus } from "@/lib/canteen-staff";
import { confirmInLanguage } from "@/lib/dashboard-language";
import { createStaff, resetStaffCode, setStaffPayments, setStaffStatus, updateStaff } from "@/lib/staff.functions";
import { orderTime } from "@/components/canteen/OrderBoard";
import { cn } from "@/lib/utils";

type Issued = { name: string; email: string; staffCode: string; code: string; emailSent: boolean };
const OTHER = "__other";

export function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="co-staff-copy"><b data-no-translate>{value}</b>
      <button type="button" className={cn(copied && "is-copied")} aria-label={label} title={label} onClick={() => { void navigator.clipboard.writeText(value).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800); }).catch(() => setCopied(false)); }}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}</button>
      <span className="sr-only" role="status">{copied ? "Copied" : ""}</span>
    </span>
  );
}

/** On Online Orders: paid orders whose counter has no active staff. Canteens that have no staff at all are not told anything. */
export function UnstaffedCounters({ canteenId, counters, onManage }: { canteenId: string; counters: string[]; onManage: () => void }) {
  const [staffed, setStaffed] = useState<string[]>([]);
  const wanted = counters.map(counterKey).sort().join();
  useEffect(() => {
    let active = true;
    const load = () => void supabase.from("canteen_staff" as never).select("counter").eq("canteen_id", canteenId).eq("status", "active")
      .then(({ data, error }) => { if (active && !error) setStaffed((data as unknown as { counter: string }[]).map((row) => row.counter)); });
    load();
    const channel = supabase.channel(`unstaffed-${canteenId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "canteen_staff", filter: `canteen_id=eq.${canteenId}` }, load).subscribe();
    return () => { active = false; void supabase.removeChannel(channel); };
  }, [canteenId, wanted]);
  const missing = !staffed.length ? [] : counters.filter((name, index) => !staffed.some((other) => sameCounter(other, name)) && counters.findIndex((other) => sameCounter(other, name)) === index);
  if (!missing.length) return null;
  return <p className="co-notice" role="status"><b data-no-translate>{missing.join(", ")}</b>{": "}<span>No active staff here, so only you see these orders. Choose Edit on a staff member to change their counter.</span>{" "}<button type="button" className="co-link" onClick={onManage}>Staff Management</button></p>;
}

/** Staff Management in the Canteen Owner Dashboard. */
export function StaffPanel({ canteenId, counters, search }: { canteenId: string; counters: string[]; search: string }) {
  const create = useServerFn(createStaff);
  const update = useServerFn(updateStaff);
  const change = useServerFn(setStaffStatus);
  const reset = useServerFn(resetStaffCode);
  const payments = useServerFn(setStaffPayments);
  const [staff, setStaff] = useState<StaffAccount[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<StaffAccount | "new" | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("canteen_staff" as never).select("id,canteen_id,staff_code,full_name,email,counter,status,must_change_code,last_sign_in_at,created_at,can_take_payments").eq("canteen_id", canteenId).order("created_at", { ascending: false });
    setFailed(!!error);
    if (!error) setStaff(data as unknown as StaffAccount[]);
  }, [canteenId]);
  useEffect(() => {
    void load();
    let timer: number | undefined;
    // Logins, changes and collected orders all write an activity row.
    const bump = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { setVersion((n) => n + 1); void load(); }, 400); };
    const channel = supabase.channel(`canteen-staff-${canteenId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "canteen_staff", filter: `canteen_id=eq.${canteenId}` }, bump)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "canteen_staff_activity", filter: `canteen_id=eq.${canteenId}` }, bump)
      .subscribe((status) => { if (status === "SUBSCRIBED") void load(); });
    return () => { window.clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [canteenId, load]);

  async function run(id: string, action: () => Promise<string>) {
    setBusy(id);
    setNotice(null);
    try { setNotice({ text: await action() }); await load(); setVersion((n) => n + 1); }
    catch (error) { setNotice({ text: error instanceof Error ? error.message : "Something went wrong. Please try again.", bad: true }); }
    finally { setBusy(""); }
  }
  function setStatus(member: StaffAccount, status: StaffStatus) {
    if (status === "inactive" && !confirmInLanguage(`Deactivate ${member.full_name}? They are logged out at once and can't log in until you activate them again.`)) return;
    if (status === "revoked" && !confirmInLanguage(`Revoke access for ${member.full_name}? This is permanent. Their order history is kept.`)) return;
    void run(member.id, async () => {
      await change({ data: { id: member.id, status } });
      return status === "active" ? `${member.full_name} can log in again.` : status === "inactive" ? `${member.full_name} was deactivated and logged out.` : `Access for ${member.full_name} was revoked.`;
    });
  }
  function setPayments(member: StaffAccount, allowed: boolean) {
    if (allowed && !confirmInLanguage(`Allow ${member.full_name} to confirm Pay at Counter payments? They then see unpaid orders of their counter and confirm that they took the money.`)) return;
    void run(member.id, async () => {
      await payments({ data: { id: member.id, allowed } });
      return allowed ? `${member.full_name} can now confirm payments.` : `${member.full_name} can no longer confirm payments.`;
    });
  }
  function resetCode(member: StaffAccount) {
    if (!confirmInLanguage(`Reset the password code of ${member.full_name}? Their current code stops working and a new temporary code is emailed to them.`)) return;
    void run(member.id, async () => {
      const made = await reset({ data: { id: member.id } });
      setIssued({ name: member.full_name, email: member.email, ...made });
      return `A new temporary code was made for ${member.full_name}.`;
    });
  }

  const q = search.trim().toLocaleLowerCase();
  const shown = (staff ?? []).filter((member) => !q || `${member.full_name} ${member.staff_code} ${member.email} ${member.counter}`.toLocaleLowerCase().includes(q));
  const active = staff?.filter((member) => member.status === "active").length ?? 0;
  // Paid orders of these counters reach only the owner until somebody is assigned.
  const uncovered = !staff?.length ? [] : counters.filter((name) => !staff.some((member) => member.status === "active" && sameCounter(member.counter, name)));

  return (
    <section className="co-staff" aria-label="Staff Management">
      <div className="co-card co-staff-intro">
        <span className="co-metric-icon"><Users aria-hidden="true" /></span>
        <div><h2>Your canteen team</h2><p>Staff see only the online orders of their own counter. Adding staff is free and needs no approval.</p></div>
        {staff && <span className="co-badge"><b data-no-translate>{active}</b><span>Active</span></span>}
        <button type="button" className="co-primary" onClick={() => { setNotice(null); setEditing("new"); }}><UserPlus aria-hidden="true" /> Add staff</button>
      </div>
      {notice && <p className="co-notice" role={notice.bad ? "alert" : "status"}>{notice.text}</p>}
      {uncovered.length > 0 && <p className="co-notice" role="status"><b data-no-translate>{uncovered.join(", ")}</b>{": "}<span>No active staff here, so only you see these orders. Choose Edit on a staff member to change their counter.</span></p>}
      {failed && <p className="co-notice" role="alert">Staff accounts could not be loaded. <button type="button" className="co-link" onClick={() => void load()}>Try again</button></p>}
      {!staff ? !failed && <p className="co-loading" role="status">Staff accounts are loading.</p>
        : !staff.length ? <div className="co-card co-empty"><Users aria-hidden="true" /><p>No staff yet.</p><span>Add your first staff member. Their login is emailed to them.</span></div>
        : !shown.length ? <div className="co-card co-empty"><Users aria-hidden="true" /><p>No staff match your search.</p></div>
        : <div className="co-staff-grid">{shown.map((member) => (
          <article key={member.id} className="co-card co-staff-card" data-status={member.status} aria-label={member.full_name}>
            <header>
              <span className={cn("co-avatar", member.status === "active" && "is-live")} aria-hidden="true">{(member.full_name[0] ?? "S").toUpperCase()}</span>
              <div><h3 data-no-translate>{member.full_name}</h3><p><Store aria-hidden="true" /><span data-no-translate>{member.counter}</span></p></div>
              <span className={cn("co-status", member.status !== "active" && "is-cancelled")}>{member.status === "active" && member.must_change_code ? "Waiting for first login" : STAFF_STATUS_LABELS[member.status]}</span>
            </header>
            <dl>
              <div><dt>Staff ID</dt><dd><CopyValue label="Copy Staff ID" value={member.staff_code} /></dd></div>
              <div><dt>Last login</dt><dd>{member.last_sign_in_at ? <span data-no-translate>{orderTime(member.last_sign_in_at)}</span> : "Never"}</dd></div>
              <div className="is-wide"><dt>Email</dt><dd data-no-translate>{member.email.split("@")[0]}<wbr />@{member.email.split("@")[1]}</dd></div>
            </dl>
            {member.status === "active" && counters.length > 0 && !counters.some((name) => sameCounter(name, member.counter)) && <p className="co-staff-hint">No dish on your menu is served at this counter, so no orders arrive here.</p>}
            {member.status !== "revoked" && <label className="co-staff-pay"><Banknote aria-hidden="true" /><span>Can confirm payments</span><input type="checkbox" role="switch" checked={!!member.can_take_payments} disabled={busy === member.id} onChange={(event) => setPayments(member, event.target.checked)} /></label>}
            {member.status !== "revoked" && <div className="co-staff-actions">
              <button type="button" className="co-outline" disabled={busy === member.id} onClick={() => { setNotice(null); setEditing(member); }}><Pencil aria-hidden="true" /> Edit</button>
              <button type="button" className="co-outline" disabled={busy === member.id} onClick={() => resetCode(member)}><KeyRound aria-hidden="true" /> Reset code</button>
              {member.status === "active"
                ? <button type="button" className="co-outline" disabled={busy === member.id} onClick={() => setStatus(member, "inactive")}><Power aria-hidden="true" /> Deactivate</button>
                : <button type="button" className="co-outline is-green" disabled={busy === member.id} onClick={() => setStatus(member, "active")}><Power aria-hidden="true" /> Activate</button>}
              <button type="button" className="co-outline is-red" disabled={busy === member.id} onClick={() => setStatus(member, "revoked")}><Ban aria-hidden="true" /> Revoke access</button>
            </div>}
            <StaffHistory staffId={member.id} version={version} />
          </article>))}</div>}
      {editing && <StaffForm member={editing === "new" ? null : editing} counters={counters} onClose={() => setEditing(null)} onSave={async (values) => {
        if (editing === "new") {
          const made = await create({ data: values });
          setIssued({ name: values.name, email: values.email, ...made });
          setNotice({ text: `${values.name} was added to your team.` });
        } else {
          await update({ data: { id: editing.id, ...values } });
          setNotice({ text: `Details of ${values.name} were saved.` });
        }
        setEditing(null);
        await load();
        setVersion((n) => n + 1);
      }} />}
      {issued && <IssuedCode issued={issued} onClose={() => setIssued(null)} />}
    </section>
  );
}

function StaffForm({ member, counters, onClose, onSave }: { member: StaffAccount | null; counters: string[]; onClose: () => void; onSave: (values: { name: string; email: string; counter: string }) => Promise<void> }) {
  const title = useId();
  const known = member && !counters.some((name) => sameCounter(name, member.counter)) ? [member.counter, ...counters] : counters;
  const [counter, setCounter] = useState(member ? known.find((name) => sameCounter(name, member.counter)) ?? member.counter : known.length === 1 ? known[0]! : known.length ? "" : OTHER);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape" && !saving) onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose, saving]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try { await onSave({ name: String(form.get("name")).trim(), email: String(form.get("email")).trim(), counter: (counter === OTHER ? String(form.get("other")) : counter).trim() }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again."); setSaving(false); }
  }
  return (
    <div className="co-modal" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <form className="co-card co-dish-form co-staff-form" role="dialog" aria-modal="true" aria-labelledby={title} onSubmit={(event) => void submit(event)}>
        <header><h2 id={title}>{member ? "Edit staff" : "Add staff"}</h2><button type="button" className="co-round" aria-label="Close" disabled={saving} onClick={onClose}><X aria-hidden="true" /></button></header>
        <div className="co-form-grid">
          <label className="is-wide">Staff name<input name="name" required minLength={2} maxLength={80} autoComplete="off" autoFocus defaultValue={member?.full_name} data-no-draft /></label>
          <label className="is-wide">Email address<input name="email" type="email" required maxLength={254} autoComplete="off" defaultValue={member?.email} data-no-draft /></label>
          <label className={cn(counter !== OTHER && "is-wide")}>Assigned counter
            <select required value={counter} onChange={(event) => setCounter(event.target.value)}>
              <option value="" disabled>Choose a counter</option>
              {known.map((name) => <option key={name} value={name} data-no-translate>{name}</option>)}
              <option value={OTHER}>Another counter</option>
            </select></label>
          {counter === OTHER && <label>Counter name<input name="other" required maxLength={30} placeholder="Counter 1" autoComplete="off" data-no-draft /></label>}
          <p className="is-wide co-staff-hint">{member ? "A counter change works at once, also if they are logged in." : "A Staff ID and a temporary password code are made automatically and emailed to this address."}</p>
          {error && <p role="alert" className="is-wide">{error}</p>}
        </div>
        <footer><button type="button" className="co-secondary" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="co-primary" disabled={saving}>{saving ? "Saving…" : member ? "Save changes" : "Create account"}</button></footer>
      </form>
    </div>
  );
}

/** Shows a new temporary code once. It stays only in this window's memory. */
function IssuedCode({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  const title = useId();
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => { done.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="co-modal">
      <section className="co-card co-staff-issued" role="alertdialog" aria-modal="true" aria-labelledby={title}>
        <span className="co-metric-icon"><KeyRound aria-hidden="true" /></span>
        <h2 id={title}>Staff login is ready</h2>
        <p><span data-no-translate>{issued.name}</span></p>
        <dl>
          <div><dt>Staff ID</dt><dd><CopyValue label="Copy Staff ID" value={issued.staffCode} /></dd></div>
          <div><dt>Temporary password code</dt><dd><CopyValue label="Copy password code" value={issued.code} /></dd></div>
        </dl>
        <p className={cn("co-staff-mail", !issued.emailSent && "is-bad")}><Mail aria-hidden="true" /><span>{issued.emailSent ? "The login was also emailed to them." : "The email could not be sent. Give them these details yourself."}</span></p>
        <p>This code can't be shown again. They choose their own code at first login.</p>
        <button ref={done} type="button" className="co-primary" onClick={onClose}>Done</button>
      </section>
    </div>
  );
}

function StaffHistory({ staffId, version }: { staffId: string; version: number }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"orders" | "activity">("orders");
  const [data, setData] = useState<{ activity: StaffActivity[]; orders: StaffCollection[] } | "failed" | null>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.all([
      supabase.from("canteen_staff_activity" as never).select("id,staff_id,action,detail,created_at").eq("staff_id", staffId).order("created_at", { ascending: false }).limit(50),
      supabase.from("canteen_order_collections" as never).select("*").eq("staff_id", staffId).order("collected_at", { ascending: false }).limit(100),
    ]).then(([activity, orders]) => {
      if (active) setData(activity.error || orders.error ? "failed" : { activity: activity.data as unknown as StaffActivity[], orders: orders.data as unknown as StaffCollection[] });
    });
    return () => { active = false; };
  }, [open, staffId, version]);
  return (
    <div className="co-staff-history">
      <button type="button" className="co-staff-more" aria-expanded={open} onClick={() => setOpen((value) => !value)}><History aria-hidden="true" /><span>Activity and collected orders</span><ChevronDown aria-hidden="true" /></button>
      {open && (!data ? <p role="status">Loading…</p> : data === "failed" ? <p role="alert">The history could not be loaded.</p> : <>
        <div className="co-staff-tabs" role="group" aria-label="History">
          <button type="button" aria-pressed={tab === "orders"} onClick={() => setTab("orders")}>Collected orders</button>
          <button type="button" aria-pressed={tab === "activity"} onClick={() => setTab("activity")}>Activity</button>
        </div>
        {tab === "orders"
          ? data.orders.length ? <ul>{data.orders.map((order) => <li key={order.order_id}><span data-no-translate><b>{order.order_number}</b> · {order.counter}</span><time dateTime={order.collected_at} data-no-translate>{orderTime(order.collected_at)}</time></li>)}</ul> : <p>No orders collected yet.</p>
          : data.activity.length ? <ul>{data.activity.map((entry) => <li key={entry.id}><span><span>{STAFF_ACTIONS[entry.action] ?? entry.action}</span>{entry.detail && <small data-no-translate>{entry.detail}</small>}</span><time dateTime={entry.created_at} data-no-translate>{orderTime(entry.created_at)}</time></li>)}</ul> : <p>No activity yet.</p>}
      </>)}
    </div>
  );
}
