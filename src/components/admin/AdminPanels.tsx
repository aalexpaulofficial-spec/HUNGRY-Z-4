import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Banknote, Check, ChevronDown, CreditCard, ImageIcon, KeyRound, Lock, Mail, MapPin, RefreshCw, Store, Ticket, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { approveApplication, approveRefund, checkOpenRefunds, checkRefundStatus, confirmCounterRefund, createCoupon, inspectRefund, issueCanteenOwnerCredentials, listCanteenOwnerIds, rejectApplication, rejectRefund, openRefundRequest, reviewCanteenLocationChange, setCanteenVisibility, setCouponActive } from "@/lib/hungry.functions";
import { REFUND_REASON_MIN, refundStage } from "@/lib/order-rules";
import { AUTOMATIC_REFUNDS, BY_HAND } from "@/lib/refund-mode";
import { cn } from "@/lib/utils";
import { visibilities } from "@/lib/access";
import { LocationPreview } from "@/components/maps/LocationPreview";
import { AskDialog, CopyCode, NewCodeDialog, type NewCode, EmailLink, Empty, Facts, Loading, Notice, SearchBox, Status, useSearch, when, type Ask } from "@/components/admin/AdminKit";

export type Application = { id: string; owner_name: string; owner_phone: string; canteen_name: string; university_name: string; campus_location: string; address?: string | null; latitude?: number | null; longitude?: number | null; contact_email: string; photo_path: string | null; notes: string | null; status: string; created_at: string };
export type Canteen = { id: string; code: string; name: string; university_name: string; contact_email: string; visibility: string; owner_user_id: string | null; application_id?: string | null; campus_location?: string; address?: string | null; created_at?: string };

/** Runs one action at a time per row, shows its result, then refreshes. */
function useActions(reload: () => Promise<void>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const closeAsk = useCallback(() => setAsk(null), []);
  async function act(id: string, run: () => Promise<string>) {
    setBusy(id);
    setMsg("");
    try {
      setMsg(await run());
      await reload();
    } catch (cause) {
      // A form check answers with a list. Only its sentence is shown.
      setMsg(cause instanceof Error ? cause.message.replace(/^\[.*?"message": "([^"]+)".*$/s, "$1") : "Action failed");
    } finally {
      setBusy(null);
    }
  }
  return { busy, msg, setMsg, act, setAsk, dialog: ask && <AskDialog ask={ask} onClose={closeAsk} /> };
}

/* ---------------- Applications ---------------- */
export function ApplicationsPanel({ rows, pending, reload }: { rows: Application[] | null; pending: boolean; reload: () => Promise<void> }) {
  const approve = useServerFn(approveApplication);
  const reject = useServerFn(rejectApplication);
  const { busy, msg, setMsg, act, setAsk, dialog } = useActions(reload);
  const [made, setMade] = useState<NewCode | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [opening, setOpening] = useState<string | null>(null);

  async function openPhoto(id: string, path: string) {
    setOpening(id);
    setMsg("");
    try {
      const { data, error } = await supabase.storage.from("canteen-registration-documents").createSignedUrl(path, 300);
      if (error || !data?.signedUrl) throw new Error("Could not open the canteen photo. Check Storage admin access.");
      setPhotos((current) => ({ ...current, [id]: data.signedUrl }));
    } catch (cause) {
      setMsg(cause instanceof Error ? cause.message : "Could not open this canteen photo.");
    } finally {
      setOpening(null);
    }
  }

  const list = rows?.filter((row) => (row.status === "pending") === pending);
  return (
    <>
      <Notice>{msg}</Notice>
      {!list ? <Loading /> : !list.length ? (
        <Empty icon={Store} title={pending ? "Nothing to review" : "No reviewed applications"} text={pending ? "New canteen applications appear here." : "Approved and rejected applications appear here."} />
      ) : (
        <div className="ad-list oz-stagger">
          {list.map((a) => {
            const mapped = a.address && a.latitude != null && a.longitude != null;
            return (
              <article key={a.id} className="ad-card">
                <header><div><h3>{a.canteen_name}</h3><p>{a.university_name} · {a.campus_location}</p></div><Status status={a.status} /></header>
                <Facts items={[["Owner", a.owner_name], ["Phone", <a href={`tel:${a.owner_phone}`}>{a.owner_phone}</a>], ["Submitted", when(a.created_at)], ["Email", <EmailLink email={a.contact_email} />, "wide"]]} />
                {a.notes && <p className="ad-quote">“{a.notes}”</p>}
                {a.photo_path && (photos[a.id]
                  ? <a href={photos[a.id]} target="_blank" rel="noopener noreferrer" className="ad-photo"><img src={photos[a.id]} alt={`${a.canteen_name} application photo`} /></a>
                  : <button type="button" disabled={opening === a.id} onClick={() => void openPhoto(a.id, a.photo_path!)} className="rd-btn-outline ad-small"><ImageIcon aria-hidden="true" />{opening === a.id ? "Preparing photo…" : "View canteen photo"}</button>)}
                {mapped ? <LocationPreview title="Registered address" address={a.address!} latitude={a.latitude!} longitude={a.longitude!} />
                  : pending && <p className="fx-note">No map location was sent with this application. The owner can add one from their dashboard after approval.</p>}
                {pending && <>
                  {mapped && (
                    <label className="ad-check">
                      <input type="checkbox" checked={!!checked[a.id]} onChange={(event) => { const on = event.currentTarget.checked; setChecked((current) => ({ ...current, [a.id]: on })); }} />
                      <span>I checked that the address is complete and the pin is on this canteen.</span>
                    </label>
                  )}
                  <div className="ad-actions">
                    <button type="button" className="rd-btn" disabled={busy === a.id || (a.latitude != null && !checked[a.id])} onClick={() => void act(a.id, async () => {
                      const r = await approve({ data: { id: a.id, locationVerified: !!checked[a.id] } });
                      setMade({ canteen: a.canteen_name, email: a.contact_email, emailSent: r.emailSent, ownerLoginId: r.ownerLoginId, ownerLoginCode: r.ownerLoginCode, canteenCode: r.code });
                      return r.emailSent
                        ? `Approved ${a.canteen_name}. Canteen Owner ID, Owner Password Code, and Student/Faculty/Guest Canteen Code were emailed to ${a.contact_email}.`
                        : `Approved ${a.canteen_name}, but the email could not be sent.`;
                    })}><Check aria-hidden="true" />{busy === a.id ? "Working…" : "Approve"}</button>
                    <button type="button" className="rd-btn-outline" disabled={busy === a.id} onClick={() => setAsk({
                      title: `Reject ${a.canteen_name}?`, text: "This application will be marked as rejected.", confirm: "Reject",
                      run: () => act(a.id, async () => { await reject({ data: { id: a.id } }); return `Rejected ${a.canteen_name}.`; }),
                    })}><X aria-hidden="true" />Reject</button>
                  </div>
                </>}
              </article>
            );
          })}
        </div>
      )}
      {made && <NewCodeDialog made={made} onClose={() => setMade(null)} />}
      {dialog}
    </>
  );
}

/* ---------------- Canteens ---------------- */
export function CanteensPanel({ rows, applications, reload }: { rows: Canteen[] | null; applications: Application[] | null; reload: () => Promise<void> }) {
  const issue = useServerFn(issueCanteenOwnerCredentials);
  const setVisibility = useServerFn(setCanteenVisibility);
  const listIds = useServerFn(listCanteenOwnerIds);
  const [ownerIds, setOwnerIds] = useState<Record<string, string> | "failed" | null>(null);
  const loadIds = useCallback(async () => {
    try { setOwnerIds(Object.fromEntries((await listIds()).map((row) => [row.canteen_id, row.login_id]))); }
    catch { setOwnerIds("failed"); }
  }, [listIds]);
  useEffect(() => { void loadIds(); }, [loadIds]);
  const [made, setMade] = useState<NewCode | null>(null);
  // Codes made while this page is open. They exist only in memory: the database keeps a hash nobody can read back.
  const [fresh, setFresh] = useState<Record<string, string>>({});
  const applicant = (c: Canteen) => applications?.find((a) => a.id === c.application_id);
  const ownerId = (id: string) => ownerIds && ownerIds !== "failed" ? ownerIds[id] ?? "" : "";
  const { busy, msg, act, setAsk, dialog } = useActions(async () => { await Promise.all([reload(), loadIds()]); });
  const askForCode = (c: Canteen) => {
    const first = !ownerId(c.id);
    setAsk({
      title: first ? "Generate the owner's login?" : "Reset the Owner Password Code?",
      text: first ? `A Canteen Owner ID and Owner Password Code for ${c.name} will be created, emailed to ${c.contact_email} and shown to you once.`
        : `A new Owner Password Code for ${c.name} will be emailed to ${c.contact_email} and shown to you once. The current code stops working. The Canteen Owner ID stays the same. This is recorded in the activity log.`,
      confirm: first ? "Generate code" : "Reset code",
      run: () => act(c.id, async () => {
        const r = await issue({ data: { canteenId: c.id } });
        setMade({ canteen: c.name, email: c.contact_email, ...r });
        setFresh((codes) => ({ ...codes, [c.id]: r.ownerLoginCode }));
        return r.emailSent ? `New Owner Password Code emailed to ${c.contact_email}.` : `A new Owner Password Code was made for ${c.name}, but the email could not be sent.`;
      }),
    });
  };
  const { query, setQuery, found } = useSearch(rows ?? [], (c) => `${c.name} ${c.university_name} ${c.code} ${ownerId(c.id)} ${c.contact_email} ${applicant(c)?.owner_name ?? ""}`);
  return (
    <>
      <Notice>{msg}</Notice>
      {!rows ? <Loading /> : !rows.length ? <Empty icon={Store} title="No approved canteens yet" text="Canteens appear here once you approve their application." /> : <>
        <SearchBox label="Search canteens" value={query} onChange={setQuery} />
        {!found.length && <Empty icon={Store} title="No canteens match" />}
        <div className="ad-list is-two oz-stagger">
          {found.map((c) => (
            <article key={c.id} className="ad-card">
              <header><div><h3>{c.name}</h3><p>{c.university_name}</p></div><Status status={c.owner_user_id ? "approved" : "waiting"}>{c.owner_user_id ? "Dashboard linked" : "Owner not signed in yet"}</Status></header>
              <dl className="ad-login">
                <div><dt>Canteen Owner ID</dt><dd>{ownerId(c.id) ? <CopyCode label={`Canteen Owner ID for ${c.name}`} value={ownerId(c.id)} /> : <span className="ad-login-none">{ownerIds === null ? "Loading…" : ownerIds === "failed" ? "Couldn't load" : "Not issued yet"}</span>}</dd></div>
                <div><dt>Canteen code</dt><dd><CopyCode label={`canteen code for ${c.name}`} value={c.code} /></dd></div>
                <div><dt>Owner Password Code</dt>
                  <dd>{fresh[c.id] ? <CopyCode key={fresh[c.id]} label={`Owner Password Code for ${c.name}`} value={fresh[c.id]!} />
                    : ownerId(c.id) ? <span className="ad-copy"><span className="ad-code is-hidden" aria-hidden="true">•••••••</span><span className="ad-login-lock"><Lock aria-hidden="true" />Protected</span></span>
                    : <span className="ad-login-none">{ownerIds === null ? "Loading…" : ownerIds === "failed" ? "Couldn't load" : "Not issued yet"}</span>}</dd>
                  <dd className="ad-login-reset">
                    <button type="button" className="rd-btn-outline ad-small" disabled={busy === c.id || ownerIds === null || ownerIds === "failed"} aria-label={`${ownerId(c.id) || ownerIds === "failed" ? "Reset" : "Generate"} Owner Password Code for ${c.name}`} onClick={() => askForCode(c)}><KeyRound aria-hidden="true" />{busy === c.id ? "Working…" : ownerId(c.id) || ownerIds === "failed" ? "Reset Code" : "Generate Code"}</button>
                    {ownerId(c.id) && <small>{fresh[c.id] ? "Visible until you leave this page." : "Saved only in protected form, so it can't be shown. Reset it to get a new one."}</small>}
                  </dd></div>
                <div><dt>Email</dt><dd><CopyCode label={`email of ${c.name}`} value={c.contact_email}><EmailLink email={c.contact_email} /></CopyCode></dd></div>
              </dl>
              <div className="rd-segment" role="group" aria-label={`Who can see ${c.name}`}>
                {visibilities.map((v) => <button key={v} type="button" disabled={busy === c.id} aria-pressed={c.visibility === v} onClick={() => void act(c.id, async () => { await setVisibility({ data: { id: c.id, visibility: v } }); return `${c.name} set to ${v}.`; })}>{v}</button>)}
              </div>
              <details className="ad-more">
                <summary>More account details<ChevronDown aria-hidden="true" /></summary>
                <Facts items={[
                  ["Owner", applicant(c)?.owner_name ?? "Not available"],
                  ["Phone", applicant(c) ? <CopyCode label={`phone of ${c.name}`} value={applicant(c)!.owner_phone}><a href={`tel:${applicant(c)!.owner_phone}`}>{applicant(c)!.owner_phone}</a></CopyCode> : "Not available"],
                  ["Campus location", c.campus_location || "Not set"],
                  ["Approved on", c.created_at ? when(c.created_at) : "Not available"],
                  ["Address", c.address || "No map address yet", "wide"]]} />
              </details>
            </article>
          ))}
        </div>
      </>}
      {made && <NewCodeDialog made={made} onClose={() => setMade(null)} />}
      {dialog}
    </>
  );
}

/* ---------------- Location changes ---------------- */
type LocationRequest = { id: string; address: string; latitude: number; longitude: number; status: string; review_note: string | null; created_at: string; canteens: { name: string; university_name: string; address: string | null; latitude: number | null; longitude: number | null } | null };

export function LocationRequestsPanel({ onReviewed }: { onReviewed: () => Promise<void> }) {
  const review = useServerFn(reviewCanteenLocationChange);
  const [rows, setRows] = useState<LocationRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("canteen_location_requests").select("*, canteens(name, university_name, address, latitude, longitude)").neq("status", "replaced").order("created_at", { ascending: false }).limit(50);
    setFailed(!!error);
    setRows(((data as unknown as LocationRequest[]) ?? []).sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending")));
  }, []);
  useEffect(() => { void load(); }, [load]);
  const { busy, msg, act, setAsk, dialog } = useActions(async () => { await Promise.all([load(), onReviewed()]); });
  const decide = (r: LocationRequest, approve: boolean, note: string) => act(r.id, async () => {
    await review({ data: { id: r.id, approve, note } });
    return approve ? `Approved the new location for ${r.canteens?.name ?? "the canteen"}. Customers see it now.` : "Location request declined. Customers still see the previous location.";
  });
  return (
    <>
      <Notice>{msg || (failed && "Location requests could not be loaded. Please try again.")}</Notice>
      {!rows ? <Loading /> : !rows.length ? <Empty icon={MapPin} title="No location requests" text="When an owner sets or moves their canteen pin, it waits here for you." /> : (
        <div className="ad-list oz-stagger">
          {rows.map((r) => (
            <article key={r.id} className="ad-card">
              <header><div><h3>{r.canteens?.name}</h3><p>{r.canteens?.university_name} · {when(r.created_at)}</p></div><Status status={r.status} /></header>
              {r.review_note && <p className="ad-quote">“{r.review_note}”</p>}
              {r.status === "pending" && <>
                <div className="ad-maps">
                  {r.canteens?.address && r.canteens.latitude != null && r.canteens.longitude != null && <LocationPreview title="Customers see now" address={r.canteens.address} latitude={r.canteens.latitude} longitude={r.canteens.longitude} />}
                  <LocationPreview title="Requested" address={r.address} latitude={r.latitude} longitude={r.longitude} />
                </div>
                <div className="ad-actions">
                  <button type="button" className="rd-btn" disabled={busy === r.id} onClick={() => void decide(r, true, "")}><Check aria-hidden="true" />Approve location</button>
                  <button type="button" className="rd-btn-outline" disabled={busy === r.id} onClick={() => setAsk({ title: "Decline this location?", text: "Customers keep seeing the current location.", note: "Reason (shown to the canteen owner)", confirm: "Decline", run: (note) => decide(r, false, note) })}><X aria-hidden="true" />Reject</button>
                </div>
              </>}
            </article>
          ))}
        </div>
      )}
      {dialog}
    </>
  );
}

/* ---------------- Refunds ---------------- */
type RefundRow = {
  id: string; order_id: string | null; subscription_id: string | null; user_id: string | null; amount: number; reason: string; status: string; source?: string; channel?: string; payment_reference?: string | null; invoice_received?: boolean;
  razorpay_payment_id?: string | null; from_app?: boolean; initiated_at?: string | null; processing_at?: string | null; failure_reason?: string | null; razorpay_refund_id: string | null; refund_reference: string | null; admin_note: string | null; retry_of?: string | null; due_on?: string | null; decided_at?: string | null; processed_at?: string | null; created_at: string;
  orders: { order_number: string; customer_name: string; status: string } | null; subscriptions: { plan_name: string; invoice_number: string } | null; customer: string; email?: string;
};
const REFUND_FILTERS = [
  { id: "requested", label: "Needs a decision", has: ["requested", "failed"] },
  { id: "processing", label: "In progress", has: ["processing"] },
  { id: "processed", label: "Completed", has: ["processed"] },
  { id: "rejected", label: "Rejected", has: ["rejected"] },
  { id: "all", label: "All", has: ["requested", "failed", "processing", "processed", "rejected"] },
] as const;
const REFUND_STAGES = { requested: "Requested", approved: "Approved", initiated: "Initiated", processing: "Processing", processed: "Completed", failed: "Failed", rejected: "Rejected" } as const;
const REFUND_SOURCES: Record<string, string> = { ready_timeout: "Automatic: the canteen did not confirm the food in time", request: "Customer's email", late_payment: "Paid after the order was cancelled", duplicate_payment: "Same subscription paid twice", razorpay: "Made directly in Razorpay", canteen_cancelled: "The canteen could not make it" };
const RAZORPAY_PAYMENTS = "https://dashboard.razorpay.com/app/payments";
const dayOf = (date: string) => new Date(`${date}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** The refund desk: record a customer's email, decide, then follow Razorpay's answer. */
export function RefundsPanel({ onChanged, invoice = "" }: { onChanged: () => Promise<void>; invoice?: string }) {
  const approve = useServerFn(approveRefund);
  const reject = useServerFn(rejectRefund);
  const open = useServerFn(openRefundRequest);
  const check = useServerFn(checkRefundStatus);
  const catchUp = useServerFn(checkOpenRefunds);
  const inspect = useServerFn(inspectRefund);
  const returned = useServerFn(confirmCounterRefund);
  const [inspected, setInspected] = useState<Record<string, { facts: [string, string][]; verdict: string }>>({});
  const [rows, setRows] = useState<RefundRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<(typeof REFUND_FILTERS)[number]["id"]>("requested");
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("refunds").select("*, orders(order_number, customer_name, status), subscriptions(plan_name, invoice_number)" as "*").order("created_at", { ascending: false }).limit(300);
    setFailed(!!error);
    const list = (data ?? []) as unknown as Omit<RefundRow, "customer">[];
    const people = [...new Set(list.filter((r) => r.user_id).map((r) => r.user_id!))];
    const { data: names } = people.length ? await supabase.from("profiles").select("id, full_name, email").in("id", people) : { data: [] };
    const personOf = new Map((names ?? []).map((p) => [p.id, p]));
    setRows(list.map((r) => ({ ...r, customer: r.orders?.customer_name ?? personOf.get(r.user_id ?? "")?.full_name ?? "Deleted account", email: personOf.get(r.user_id ?? "")?.email })));
  }, []);
  useEffect(() => {
    void load();
    // Finds an answer from Razorpay whose webhook never arrived.
    catchUp().then((r) => { if (r?.changed) void load(); }).catch(() => undefined);
    const channel = supabase.channel(`admin-refunds-${Math.random().toString(36).slice(2)}`).on("postgres_changes", { event: "*", schema: "public", table: "refunds" }, load).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load, catchUp]);
  const { busy, msg, act, setAsk, dialog } = useActions(async () => { await Promise.all([load(), onChanged()]); });
  const retried = new Set(rows?.map((r) => r.retry_of).filter(Boolean));
  // A failed attempt that was retried is history. Only its retry needs attention.
  const groupOf = (r: RefundRow) => (r.status === "failed" && retried.has(r.id) ? "all" : r.status);
  const within = (id: string) => (rows ?? []).filter((r) => id === "all" || (REFUND_FILTERS.find((f) => f.id === id)!.has as readonly string[]).includes(groupOf(r)));
  const { query, setQuery, found } = useSearch(within(filter), (r) => `${r.orders?.order_number ?? ""} ${r.subscriptions?.invoice_number ?? ""} ${r.customer} ${r.email ?? ""} ${r.payment_reference ?? ""} ${r.razorpay_payment_id ?? ""} ${r.razorpay_refund_id ?? ""}`);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sent = event.currentTarget;
    const fd = new FormData(sent);
    const text = (key: string) => String(fd.get(key) ?? "").trim();
    void act("new", async () => {
      const result = await open({ data: { orderNumber: text("orderNumber"), paymentReference: text("paymentReference"), reason: text("reason"), invoiceReceived: fd.get("invoice") === "on" } });
      sent.reset();
      setFilter("requested");
      return `Refund request opened for ${result.orderNumber}. ${result.emailed === false ? "The customer sees it in the app, but the email could not be sent." : "The customer has been told."} Approve or reject it under Needs a decision.`;
    });
  }

  // Waiting requests come first. The form leads only when an admin came here to refund a given invoice.
  const form = (
    <form onSubmit={submit} className="ad-card ad-form is-static" aria-label="Open a refund request">
      <h3>Open a refund request</h3>
      <p className="is-wide">For a customer who wrote to official@flamesone.com. No money moves until you approve the request.</p>
      <label>Order ID or subscription invoice<input name="orderNumber" required minLength={4} maxLength={40} autoComplete="off" defaultValue={invoice} className="rd-input ad-upper" /></label>
      <label>Payment reference<input name="paymentReference" required minLength={4} maxLength={80} autoComplete="off" placeholder="pay_…, UPI reference or “counter”" className="rd-input" /></label>
      <label className="is-wide">Reason<input name="reason" required minLength={3} maxLength={480} autoComplete="off" className="rd-input" /></label>
      <span className="is-wide"><label className="ad-check"><input type="checkbox" name="invoice" required /><span>The customer attached their invoice and it matches this purchase</span></label></span>
      <button type="submit" className="rd-btn is-wide" disabled={busy === "new"}>{busy === "new" ? "Opening…" : "Open request"}</button>
    </form>
  );

  return (
    <>
      {invoice && form}
      <Notice>{msg}</Notice>
      {failed && <p role="alert" className="rd-notice ad-notice">Refunds could not be loaded. <button type="button" onClick={() => void load()}>Try again</button></p>}
      <div className="oz-chips ad-chips" role="group" aria-label="Show refunds">
        {REFUND_FILTERS.map((f) => <button key={f.id} type="button" className={cn("oz-chip", filter === f.id && "is-on")} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}{!!rows && within(f.id).length > 0 && ` · ${within(f.id).length}`}</button>)}
      </div>
      {(rows?.length ?? 0) > 5 && <SearchBox label="Search refunds" value={query} onChange={setQuery} />}
      {!rows ? <Loading /> : !found.length ? <Empty icon={Banknote} title={query ? "No refund matches" : filter === "requested" ? "Nothing needs a decision" : "No refunds here"} text={query || filter !== "requested" ? "" : "Requests from customers appear here, with payments that arrived late or twice."} /> : (
        <div className="ad-list is-two oz-stagger">
          {found.map((r) => {
            const reference = r.orders?.order_number ?? r.subscriptions?.invoice_number ?? "–";
            const purchase = r.orders ? `order ${reference}` : `the ${r.subscriptions?.plan_name ?? ""} subscription ${reference}`;
            const retry = r.status === "failed" && !retried.has(r.id);
            /** Approved, but Razorpay does not let HUNGRY Z send it. */
            const refused = r.failure_reason === BY_HAND;
            const unclear = r.channel !== "counter" && AUTOMATIC_REFUNDS && !refused && r.status === "processing" && !r.razorpay_refund_id;
            // Approved, but nobody has refunded it in Razorpay yet.
            const atCounter = r.channel === "counter";
            const byHand = !atCounter && (!AUTOMATIC_REFUNDS || refused) && refundStage(r) === "approved";
            const late = r.status === "processing" && !!r.due_on && r.due_on < new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            const owed = r.source === "late_payment" || r.source === "duplicate_payment" || r.source === "canteen_cancelled";
            return (
              <article key={r.id} className="ad-card">
                <header>
                  <div><h3>₹{r.amount}</h3><p>{r.orders ? "Order" : r.subscriptions?.plan_name ?? "Subscription"} <b data-no-translate>{reference}</b> · <span data-no-translate>{r.customer}</span>{r.email && <> · <span data-no-translate>{r.email}</span></>}</p></div>
                  <Status status={late || unclear ? "failed" : r.status}>{unclear ? "Approved, not sent" : late ? `${REFUND_STAGES[refundStage(r)]}, late` : REFUND_STAGES[refundStage(r)]}</Status>
                </header>
                {r.source !== "razorpay" && (!owed || r.source === "canteen_cancelled") && <p className="ad-quote">“{r.reason}”</p>}
                <Facts items={[
                  ["From", r.from_app && r.source !== "ready_timeout" ? "Customer, in the app" : REFUND_SOURCES[r.source ?? "request"] ?? "–"],
                  ["Opened", when(r.created_at)],
                  ...(atCounter ? [["Paid", "At the canteen counter"] as const] : []),
                  ...(r.orders ? [["Order status", <span className="capitalize">{r.orders.status.replaceAll("_", " ")}</span>] as const] : []),
                  ...(r.razorpay_payment_id ? [["Razorpay payment ID", <CopyCode label="Razorpay payment ID" value={r.razorpay_payment_id} plain />] as const] : []),
                  ...(r.payment_reference && r.payment_reference !== r.razorpay_payment_id ? [["Payment reference", <span className="ad-id">{r.payment_reference}</span>] as const] : []),
                  ...(r.source === "request" && !r.from_app && r.status === "requested" ? [["Invoice", r.invoice_received ? "Received" : "Not recorded"] as const] : []),
                  ...(r.decided_at ? [[r.status === "rejected" ? "Rejected" : "Approved", when(r.decided_at)] as const] : []),
                  ...(r.initiated_at ? [["Initiated", when(r.initiated_at)] as const] : []),
                  ...(r.status === "processing" && r.due_on ? [["Target date", dayOf(r.due_on)] as const] : []),
                  ...(r.processed_at ? [["Completed", when(r.processed_at)] as const] : []),
                  ...(r.razorpay_refund_id ? [["Razorpay refund", <span className="ad-id">{r.razorpay_refund_id}</span>] as const] : []),
                  ...(r.refund_reference ? [["Bank reference (RRN/ARN/UTR)", <span className="ad-id">{r.refund_reference}</span>] as const] : []),
                  ...(r.admin_note ? [["Note", r.admin_note] as const] : []),
                ]} />
                {(r.status === "requested" || retry) && r.failure_reason && <p className="rd-form-error">{r.failure_reason}</p>}
                {inspected[r.id] && <div role="status"><Facts items={inspected[r.id]!.facts} /><p className="fx-note mt-3">{inspected[r.id]!.verdict}</p></div>}
                {(r.status === "requested" || retry) && (
                  <div className="ad-actions">
                    <button type="button" className="rd-btn" disabled={busy !== null} onClick={() => setAsk({
                      title: AUTOMATIC_REFUNDS && !atCounter ? `Refund ₹${r.amount}?` : `Approve ₹${r.amount} refund?`,
                      text: atCounter ? `The customer will be told that ₹${r.amount} for ${purchase} is approved. The customer paid the canteen directly, so the canteen gives the money back at its counter and confirms it. An approval cannot be undone.` : !AUTOMATIC_REFUNDS ? `The customer will be told that ₹${r.amount} for ${purchase} is approved.${r.subscriptions && r.source === "request" ? " Their plan ends straight away." : ""} HUNGRY Z sends no money: you then refund it yourself in the Razorpay Dashboard. An approval cannot be undone.` : `₹${r.amount} for ${purchase} goes back to ${r.customer} through Razorpay.${r.subscriptions && r.source === "request" ? " Their plan ends straight away." : ""} This cannot be undone.`,
                      confirm: atCounter || !AUTOMATIC_REFUNDS ? "Approve" : retry ? "Retry refund" : "Approve and refund",
                      run: () => act(r.id, async () => {
                        const result = await approve({ data: { id: r.id } });
                        if (result.status !== "failed") setFilter("processing");
                        if (atCounter) return `Approved. The canteen now gives ₹${r.amount} back at its counter.`;
                        if (result.status === "approved") return `Approved. ${AUTOMATIC_REFUNDS ? "Razorpay does not let HUNGRY Z send refunds yet. " : ""}Now refund ₹${r.amount} in the Razorpay Dashboard.`;
                        return result.status === "failed" ? "Razorpay marked this refund as failed. The customer has been told. You can retry it." : "Approved and sent to Razorpay. It shows as completed when Razorpay confirms it.";
                      }),
                    })}><Check aria-hidden="true" />{busy === r.id ? "Working…" : !retry ? "Approve" : AUTOMATIC_REFUNDS ? "Retry refund" : "Approve again"}</button>
                    {!retry && !owed && <button type="button" className="rd-btn-outline" disabled={busy !== null} onClick={() => setAsk({ title: "Reject this refund?", text: r.source === "ready_timeout" ? "Reject this only when you know why, for example when the food was handed over after all. The customer will be told, with your reason." : "The customer will be told, with your reason.", note: "Reason, at least 10 letters (sent to the customer)", noteNeeded: REFUND_REASON_MIN, confirm: "Reject", run: (note) => act(r.id, async () => { await reject({ data: { id: r.id, note } }); return "Refund rejected. The customer has been told."; }) })}><X aria-hidden="true" />Reject</button>}
                  </div>
                )}
                {AUTOMATIC_REFUNDS && (retry || (r.status === "requested" && r.failure_reason)) && (
                  <div className="ad-actions">
                    <button type="button" className="rd-btn-outline" disabled={busy !== null} onClick={() => void act(`inspect:${r.id}`, async () => { const result = await inspect({ data: { id: r.id } }); setInspected((all) => ({ ...all, [r.id]: result })); return ""; })}><RefreshCw aria-hidden="true" />{busy === `inspect:${r.id}` ? "Checking…" : "Check now"}</button>
                    <a className="rd-btn-outline" href={RAZORPAY_PAYMENTS} target="_blank" rel="noreferrer" aria-label="Open the Razorpay Dashboard">Razorpay</a>
                  </div>
                )}
                {r.status === "requested" && owed && <p className="fx-note">This money is owed to the customer, so it can only be approved.</p>}
                {byHand && <p className="fx-note">Copy the payment ID, open it in Razorpay and refund the full ₹{r.amount} once. This page updates when Razorpay confirms it.</p>}
                {atCounter && r.status === "processing" && r.order_id && <>
                  <p className="fx-note">The canteen gives this money back at its counter and confirms it. Confirm it here only if the canteen cannot.</p>
                  <div className="ad-actions"><button type="button" className="rd-btn-outline" disabled={busy !== null} onClick={() => setAsk({ title: "Was the money returned?", text: `Confirm only after ${r.customer} received ₹${r.amount} at the counter. The customer will be told that the refund is complete.`, confirm: "Money returned", run: () => act(r.id, async () => { await returned({ data: { orderId: r.order_id! } }); return "Refund completed. The customer has been told."; }) })}><Check aria-hidden="true" />{busy === r.id ? "Working…" : "Confirm money returned"}</button></div>
                </>}
                {!atCounter && r.status === "processing" && (
                  <div className="ad-actions">{byHand && <a className="rd-btn" style={{ flexBasis: "16rem" }} href={RAZORPAY_PAYMENTS} target="_blank" rel="noreferrer">Open Razorpay Dashboard</a>}<button type="button" className="rd-btn-outline" disabled={busy !== null} onClick={() => void act(r.id, async () => {
                    const { status } = await check({ data: { id: r.id } });
                    if (status === "approved") return "Razorpay shows no refund for this payment yet. Refund it in the Razorpay Dashboard.";
                    return status === "processed" ? "Razorpay has completed this refund." : status === "failed" ? "Razorpay says this refund failed. It is back under Needs a decision." : "Razorpay is still working on this refund.";
                  })}><RefreshCw aria-hidden="true" />{busy === r.id ? "Checking…" : "Check with Razorpay"}</button></div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {!invoice && form}
      {dialog}
    </>
  );
}

/* ---------------- Coupons ---------------- */
type CouponRow = { id: string; code: string; description: string; discount_type: string; discount_value: number; max_discount: number | null; min_order_value: number; expires_at: string | null; usage_limit: number | null; per_user_limit: number; active: boolean; first_order_only: boolean; canteen_id: string | null; eligible_roles: string[] | null };

export function CouponsPanel({ canteens }: { canteens: Canteen[] }) {
  const create = useServerFn(createCoupon);
  const toggle = useServerFn(setCouponActive);
  const [rows, setRows] = useState<CouponRow[] | null>(null);
  const [uses, setUses] = useState<Record<string, number>>({});
  const load = useCallback(async () => {
    const [{ data }, { data: redeemed }] = await Promise.all([
      supabase.from("coupons").select("*").order("created_at", { ascending: false }),
      supabase.from("coupon_redemptions").select("coupon_id, status").in("status", ["reserved", "used"]),
    ]);
    setRows((data as CouponRow[]) ?? []);
    const count: Record<string, number> = {};
    (redeemed ?? []).forEach((r) => (count[r.coupon_id] = (count[r.coupon_id] ?? 0) + 1));
    setUses(count);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const { busy, msg, act } = useActions(load);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    const text = (key: string) => String(fd.get(key) ?? "").trim();
    const num = (key: string) => (text(key) === "" ? null : Number(text(key)));
    const date = (key: string) => (text(key) ? new Date(text(key)).toISOString() : null);
    const roles = (["student", "faculty", "guest"] as const).filter((r) => fd.get(`role_${r}`) === "on");
    void act("new", async () => {
      await create({
        data: {
          code: text("code").toUpperCase(),
          description: String(fd.get("description") ?? ""),
          discountType: fd.get("discountType") === "flat" ? "flat" : "percent",
          discountValue: Number(fd.get("discountValue")),
          maxDiscount: num("maxDiscount"),
          minOrderValue: num("minOrderValue") ?? 0,
          startsAt: date("startsAt"),
          expiresAt: date("expiresAt"),
          usageLimit: num("usageLimit"),
          perUserLimit: num("perUserLimit") ?? 1,
          canteenId: text("canteenId") || null,
          eligibleRoles: roles.length === 3 ? null : roles,
          firstOrderOnly: fd.get("firstOrderOnly") === "on",
        },
      });
      form.reset();
      return "Coupon created.";
    });
  }

  return (
    <div className="ad-coupons">
      <form onSubmit={submit} className="ad-card ad-form" aria-label="New coupon">
        <h3>New coupon</h3>
        <label>Code<input name="code" required placeholder="WELCOME10" className="rd-input ad-upper" maxLength={20} /></label>
        <label>Description<input name="description" placeholder="Shown to customers" className="rd-input" maxLength={200} /></label>
        <label>Discount type<select name="discountType" className="rd-input" defaultValue="percent"><option value="percent">Percent off</option><option value="flat">Flat ₹ off</option></select></label>
        <label>Discount value (% or ₹)<input name="discountValue" type="number" inputMode="numeric" min={1} required placeholder="10" className="rd-input" /></label>
        <label>Max discount ₹<input name="maxDiscount" type="number" inputMode="numeric" min={1} placeholder="No limit" className="rd-input" /></label>
        <label>Minimum order ₹<input name="minOrderValue" type="number" inputMode="numeric" min={0} placeholder="0" className="rd-input" /></label>
        <label>Starts<input name="startsAt" type="datetime-local" className="rd-input" /></label>
        <label>Expires<input name="expiresAt" type="datetime-local" className="rd-input" /></label>
        <label>Total uses<input name="usageLimit" type="number" inputMode="numeric" min={1} placeholder="Unlimited" className="rd-input" /></label>
        <label>Uses per customer<input name="perUserLimit" type="number" inputMode="numeric" min={1} defaultValue={1} className="rd-input" /></label>
        <label className="is-wide">Canteen<select name="canteenId" className="rd-input" defaultValue=""><option value="">All canteens</option>{canteens.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <fieldset className="is-wide"><legend>Who can use it</legend>
          {["student", "faculty", "guest"].map((r) => <label key={r} className="ad-check capitalize"><input type="checkbox" name={`role_${r}`} defaultChecked /><span>{r}</span></label>)}
          <label className="ad-check"><input type="checkbox" name="firstOrderOnly" /><span>First order only</span></label>
        </fieldset>
        <button disabled={busy === "new"} className="rd-btn is-wide">{busy === "new" ? "Saving…" : "Create coupon"}</button>
      </form>
      <div>
        <Notice>{msg}</Notice>
        {!rows ? <Loading /> : !rows.length ? <Empty icon={Ticket} title="No coupons yet" text="Create your first coupon with the form." /> : (
          <div className="ad-list oz-stagger">
            {rows.map((c) => (
              <article key={c.id} className="ad-card">
                <header>
                  <div><h3 className="ad-code" data-no-translate>{c.code}</h3><p>{c.discount_type === "percent" ? `${c.discount_value}% off` : `₹${c.discount_value} off`}{c.max_discount ? ` (max ₹${c.max_discount})` : ""}{c.description ? ` · ${c.description}` : ""}</p></div>
                  <button type="button" role="switch" aria-checked={c.active} aria-label={`${c.code} active`} disabled={busy === c.id} className="ad-switch" onClick={() => void act(c.id, async () => { await toggle({ data: { id: c.id, active: !c.active } }); return `${c.code} is now ${c.active ? "off" : "on"}.`; })}><i /></button>
                </header>
                <Facts items={[
                  ["Minimum order", `₹${c.min_order_value}`], ["Used", `${uses[c.id] ?? 0}${c.usage_limit ? ` of ${c.usage_limit}` : ""}`],
                  ["Per customer", `${c.per_user_limit}${c.first_order_only ? " · first order only" : ""}`], ["Ends", c.expires_at ? when(c.expires_at) : "No end date"],
                ]} />
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Payments ---------------- */
type PaymentRow = { id: string; razorpay_payment_id: string; razorpay_order_id: string; amount_paise: number; status: string; method: string | null; error_description: string | null; signature_verified: boolean; created_at: string; orders: { order_number: string } | null };

export function PaymentsPanel({ version }: { version: number }) {
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  useEffect(() => {
    void supabase.from("payments").select("*, orders(order_number)").order("created_at", { ascending: false }).limit(200).then(({ data }) => setRows((data as unknown as PaymentRow[]) ?? []));
  }, [version]);
  const { query, setQuery, found } = useSearch(rows ?? [], (p) => `${p.orders?.order_number ?? ""} ${p.razorpay_payment_id} ${p.method ?? ""} ${p.status}`);
  if (!rows) return <Loading />;
  if (!rows.length) return <Empty icon={CreditCard} title="No online payments yet" text="Razorpay payments appear here." />;
  return (
    <>
      <SearchBox label="Search payments" value={query} onChange={setQuery} />
      {!found.length ? <Empty icon={CreditCard} title="No payments match" /> : (
        <ul className="ad-rows">
          {found.map((p) => (
            <li key={p.id}>
              <span className="ad-row-icon" aria-hidden="true"><CreditCard /></span>
              <div><p><b data-no-translate>{p.orders?.order_number ?? "Order"}</b> · {when(p.created_at)}</p><p className="ad-id">{p.razorpay_payment_id} · {p.method ?? "—"}</p>{p.error_description && <p className="rd-form-error">{p.error_description}</p>}</div>
              <div className="ad-row-end"><b>₹{p.amount_paise / 100}</b><Status status={p.status} /></div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ---------------- Email log ---------------- */
type EmailRow = { id: string; kind: string; recipient: string; subject: string; status: string; error: string | null; attempts: number; created_at: string };

export function EmailLogPanel() {
  const [rows, setRows] = useState<EmailRow[] | null>(null);
  useEffect(() => {
    const load = () => void supabase.from("email_logs").select("*").order("created_at", { ascending: false }).limit(200).then(({ data }) => setRows((data as EmailRow[]) ?? []));
    load();
    const channel = supabase.channel(`admin-emails-${Math.random().toString(36).slice(2)}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "email_logs" }, load).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, []);
  const { query, setQuery, found } = useSearch(rows ?? [], (r) => `${r.subject} ${r.recipient} ${r.kind} ${r.status}`);
  if (!rows) return <Loading />;
  if (!rows.length) return <Empty icon={Mail} title="No emails sent yet" />;
  return (
    <>
      <SearchBox label="Search emails" value={query} onChange={setQuery} />
      {!found.length ? <Empty icon={Mail} title="No emails match" /> : (
        <ul className="ad-rows">
          {found.map((r) => (
            <li key={r.id}>
              <span className="ad-row-icon" aria-hidden="true"><Mail /></span>
              <div><p><b>{r.subject}</b></p><p>{r.recipient}</p><p className="fx-note">{r.kind} · {when(r.created_at)} · {r.attempts} attempt{r.attempts === 1 ? "" : "s"}</p>{r.error && <p className="rd-form-error">{r.error}</p>}</div>
              <div className="ad-row-end"><Status status={r.status} /></div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
