import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, Landmark, Receipt, Trash2, TriangleAlert } from "lucide-react";
import { AskDialog, Empty, Facts, Loading, Notice, SearchBox, Status, useSearch, type Ask } from "@/components/admin/AdminKit";
import { addBusinessEntry, deleteBusinessEntry, getBusinessOverview, saveInvoiceDetails, saveSubscriptionPlans, setSubscriptionRequired } from "@/lib/hungry.functions";
import { planPeriod, rupees, subscriptionDate, type SubscriptionPlan } from "@/lib/subscription-plans";
import { cn } from "@/lib/utils";

type Overview = Awaited<ReturnType<typeof getBusinessOverview>>;
const DAY = 24 * 60 * 60_000;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const midnight = (day: string) => new Date(`${day}T00:00:00+05:30`);

export type RangeId = "month" | "last" | "year" | "all";
const RANGES: { id: RangeId; label: string }[] = [{ id: "month", label: "This month" }, { id: "last", label: "Last month" }, { id: "year", label: "This year" }, { id: "all", label: "All time" }];
/** Whole days in India, as [from, to). */
export function rangeFor(id: RangeId, day = today()) {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const month = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); return midnight(d.toISOString().slice(0, 10)); };
  const tomorrow = new Date(midnight(day).getTime() + DAY);
  const from = id === "all" ? midnight("2025-01-01") : id === "year" ? midnight(`${y}-01-01`) : id === "last" ? month(-1) : month(0);
  return { from: from.toISOString(), to: (id === "last" ? month(0) : tomorrow).toISOString() };
}

const money = (paise: number) => `${paise < 0 ? "−" : ""}₹${(Math.abs(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** What is left for the HUNGRY Team. Canteen money is never part of it. */
export function teamProfit(r: NonNullable<Overview["report"]>) {
  return r.subscriptions.collected - r.subscriptions.refunded - r.subscriptions.gst - r.fees.food - r.fees.subscriptions - r.expenses;
}

function useOverview(range: RangeId, version: number) {
  const load = useServerFn(getBusinessOverview);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const reload = useCallback(async () => {
    try { setData(await load({ data: rangeFor(range) })); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "The accounts could not be loaded."); }
  }, [load, range]);
  useEffect(() => { void reload(); }, [reload, version]);
  const act = async (run: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMessage("");
    let ok = true;
    try { await run(); setMessage(done); } catch (e) { ok = false; setMessage(e instanceof Error ? e.message.replace(/^\[.*"message": "([^"]+)".*$/s, "$1") : "Could not save. Please try again."); }
    await reload();
    setBusy(false);
    return ok;
  };
  return { data, error, busy, message, act };
}

const Failed = ({ text }: { text: string }) => <Empty icon={TriangleAlert} title="This page could not be loaded" text={text} />;
/** Names the parts that did not load. The rest of the page keeps working. */
const Problems = ({ list }: { list: string[] }) => !list.length ? null : <p role="alert" className="ad-problem"><TriangleAlert aria-hidden="true" /><span><b>Some details could not be loaded.</b> {list.join(" · ")}</span></p>;

/** Admin > Subscriptions: the order rule, plans and every subscription payment. */
export function SubscriptionsPanel({ version, onRefund }: { version: number; onRefund: (invoice: string) => void }) {
  const { data, error, busy, message, act } = useOverview("month", version);
  const require = useServerFn(setSubscriptionRequired), savePlans = useServerFn(saveSubscriptionPlans);
  const [ask, setAsk] = useState<Ask | null>(null);
  const { query, setQuery, found } = useSearch(data?.subscriptions ?? [], (s) => `${s.customer} ${s.invoice_number} ${s.plan_name} ${s.status}`);
  if (error && !data) return <Failed text={error} />;
  if (!data) return <Loading />;
  const on = data.settings?.subscription_required === true, sold = data.report?.subscriptions;
  return (
    <>
      <Problems list={data.problems} />
      <Notice>{message}</Notice>
      <div className="ad-list">
        <section className="ad-card">
          <header>
            <div><h3>Subscription needed to order</h3><p>{!data.settings ? "This setting could not be loaded, so it cannot be changed right now." : on ? "On. Each customer's first 3 orders are free. After that they need an active plan, online or at the counter." : "Off. Everyone can order. Switch this on when you are ready to start selling plans."}</p></div>
            <button type="button" role="switch" aria-checked={on} aria-label="Subscription needed to order" disabled={busy || !data.settings} className="ad-switch" onClick={() => setAsk({
              title: on ? "Let everyone order?" : "Require a subscription to order?",
              text: on ? "Customers will be able to order without a plan. Plans already bought keep running and are not refunded." : "From now on, customers without an active plan can place only their first 3 orders. Orders already placed are not affected.",
              confirm: on ? "Switch off" : "Switch on",
              run: async () => { await act(() => require({ data: { required: !on } }), on ? "Everyone can order now." : "A subscription is now needed to order."); },
            })}><i /></button>
          </header>
          <Facts items={[["Active subscribers", sold?.active ?? "—"], ["Sold this month", sold?.payments ?? "—"], ["Collected this month", sold ? money(sold.collected) : "—"], ["Refunded this month", sold ? money(sold.refunded) : "—"]]} />
        </section>
        {data.plans.length > 0 && <PlansForm key={data.plans.map((p) => `${p.price}${p.active}`).join()} plans={data.plans} busy={busy} onSave={(plans) => void act(() => savePlans({ data: { plans } }), "Plans saved. New purchases use these prices.")} />}
      </div>
      <h2 className="ad-h">Subscription payments</h2>
      <SearchBox label="Search subscriptions" value={query} onChange={setQuery} />
      {!data.subscriptions ? <Empty icon={TriangleAlert} title="Payments could not be loaded" text="Please try again in a moment." /> : !found.length ? <Empty icon={BadgeCheck} title={query ? "No subscription matches" : "No subscriptions yet"} text={query ? "" : "Paid subscriptions appear here."} /> : (
        <ul className="ad-rows">
          {found.map((s) => {
            const running = s.status === "paid" && !!s.ends_at && Date.parse(s.ends_at) > Date.now();
            return (
              <li key={s.id}>
                <span className="ad-row-icon" aria-hidden="true"><BadgeCheck /></span>
                <div>
                  <p><b data-no-translate>{s.customer}</b> · {s.customer_role}</p>
                  <p>{s.plan_name} · {rupees(s.amount)} · {s.starts_at && s.ends_at && `${subscriptionDate(s.starts_at)} – ${subscriptionDate(s.ends_at)}`}</p>
                  <p className="fx-note">{s.invoice_number}</p>
                </div>
                <div className="ad-row-end">
                  <Status status={s.status === "paid" ? (running ? "approved" : "ended") : s.status === "refunded" ? "failed" : "pending"}>{s.status === "paid" ? (running ? "Active" : "Ended") : s.status === "refunded" ? "Refunded" : "Refunding"}</Status>
                  {s.status === "paid" && <button type="button" className="ad-link" onClick={() => onRefund(s.invoice_number ?? "")}>Refund</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {ask && <AskDialog ask={ask} onClose={() => setAsk(null)} />}
    </>
  );
}

function PlansForm({ plans, busy, onSave }: { plans: SubscriptionPlan[]; busy: boolean; onSave: (plans: Pick<SubscriptionPlan, "id" | "price" | "active">[]) => void }) {
  const [rows, setRows] = useState(plans);
  const change = (id: string, next: Partial<SubscriptionPlan>) => setRows((all) => all.map((p) => (p.id === id ? { ...p, ...next } : p)));
  const valid = rows.every((p) => Number.isInteger(p.price) && p.price > 0) && rows.some((p) => p.active);
  return (
    <form className="ad-card" aria-label="Plans" onSubmit={(event) => { event.preventDefault(); if (valid) onSave(rows.map(({ id, price, active }) => ({ id, price, active }))); }}>
      <header><div><h3>Plans</h3><p>A new price applies to new purchases only. Periods already bought do not change.</p></div></header>
      <ul className="ad-plans">
        {rows.map((p) => (
          <li key={p.id}>
            <div><b>{p.name}</b><span>{planPeriod(p)}</span></div>
            <label><span className="sr-only">{p.name} price in rupees</span><i aria-hidden="true">₹</i><input className="rd-input" type="number" inputMode="numeric" min={1} max={100000} required value={p.price || ""} onChange={(event) => change(p.id, { price: Number(event.target.value) })} /></label>
            <button type="button" role="switch" aria-checked={p.active} aria-label={`${p.name} on sale`} className="ad-switch" onClick={() => change(p.id, { active: !p.active })}><i /></button>
          </li>
        ))}
      </ul>
      {!rows.some((p) => p.active) && <p role="alert" className="rd-form-error">Keep at least one plan on sale.</p>}
      <button className="rd-btn ad-small" disabled={busy || !valid}>{busy ? "Saving…" : "Save plans"}</button>
    </form>
  );
}

const CATEGORIES = { hosting: "Hosting and software", messaging: "Email and messages", marketing: "Marketing", salaries: "Salaries", legal: "Legal and accounting", taxes: "Taxes and fees", other: "Other" } as const;

/** Admin > Accounts: canteen money, subscription income, fees, expenses and profit, each kept apart. */
export function AccountsPanel({ version }: { version: number }) {
  const [range, setRange] = useState<RangeId>("month");
  const { data, error, busy, message, act } = useOverview(range, version);
  const add = useServerFn(addBusinessEntry), remove = useServerFn(deleteBusinessEntry), saveInvoice = useServerFn(saveInvoiceDetails);
  const [ask, setAsk] = useState<Ask | null>(null);
  if (error && !data) return <Failed text={error} />;
  if (!data) return <Loading />;
  const r = data.report;
  if (!r) return <><Problems list={data.problems} /><Failed text="The revenue report is missing, so the accounts cannot be worked out." /></>;
  const profit = teamProfit(r);
  const nameOf = new Map(r.canteens.map((c) => [c.id, c.name]));
  const read = (event: React.FormEvent<HTMLFormElement>) => { event.preventDefault(); const form = event.currentTarget, fd = new FormData(form); return { form, text: (key: string) => String(fd.get(key) ?? "").trim(), on: (key: string) => fd.get(key) === "on" }; };
  const erase = (kind: "expense" | "settlement", id: string, what: string) => setAsk({ title: "Delete this entry?", text: `${what} is removed from the accounts. This cannot be undone.`, confirm: "Delete", run: async () => { await act(() => remove({ data: { kind, id } }), "Entry deleted."); } });
  const lines: [string, number, string?][] = [
    ["Subscriptions sold", r.subscriptions.collected],
    ["Subscription refunds", -r.subscriptions.refunded],
    ...(r.subscriptions.gst ? [["GST to pay on subscriptions", -r.subscriptions.gst] as [string, number]] : []),
    ["Razorpay fees on food orders", -r.fees.food, "Paid by HUNGRY Z, so canteens receive the full food price"],
    ["Razorpay fees on subscriptions", -r.fees.subscriptions],
    ["Operating expenses", -r.expenses],
  ];
  return (
    <>
      <div className="oz-chips ad-chips" role="group" aria-label="Period">
        {RANGES.map((x) => <button key={x.id} type="button" className={cn("oz-chip", range === x.id && "is-on")} aria-pressed={range === x.id} onClick={() => setRange(x.id)}>{x.label}</button>)}
      </div>
      <Problems list={data.problems} />
      <Notice>{message}</Notice>
      <div className="ad-list">
        <section className="ad-card" aria-label="HUNGRY Team profit">
          <header><div><h3>HUNGRY Team profit</h3><p>Subscription income after every cost. Food money is not included.</p></div></header>
          <dl className="ad-ledger">
            {lines.map(([label, value, hint]) => <div key={label}><dt>{label}{hint && <small>{hint}</small>}</dt><dd>{money(value)}</dd></div>)}
            <div className={cn("is-total", profit < 0 && "is-loss")}><dt>{profit < 0 ? "Loss" : "Profit"}</dt><dd>{money(profit)}</dd></div>
          </dl>
          {r.fees.estimated && <p className="fx-note">Some fees are estimated at 2% + 18% GST, because Razorpay has not reported the exact fee for older payments.</p>}
        </section>

        <section className="ad-card" aria-label="Food money">
          <header><div><h3>Food money for canteens</h3><p>This belongs to the canteens. It is never counted as HUNGRY Z income.</p></div></header>
          <Facts items={[["Collected online", money(r.food.collected)], ["Refunded", money(r.food.refunded)], ["Sent to canteens", money(r.food.settled)], ["Paid at counters", money(r.food.counter)], ["Counter payments", r.food.counter_payments ?? 0], ["Returned at counters", money(r.food.counter_refunded ?? 0)]]} />
          <p className="fx-note">Counter payments go straight to the canteen. They have no Razorpay fee and are not part of a payout.</p>
          <h4 className="ad-sub">Balance of each canteen, since the start</h4>
          {!r.canteens.length ? <p className="fx-note">Canteens appear here after their first online payment.</p> : (
            <ul className="ad-balances">{r.canteens.map((c) => (
              <li key={c.id}><div><b data-no-translate>{c.name}</b><span>{money(c.collected)} collected · {money(c.refunded)} refunded{c.held > 0 && ` · ${money(c.held)} held for refunds`} · {money(c.settled)} sent</span></div><strong>{money(Math.abs(c.due))}<small>{c.due < 0 ? "to take from the next payout" : "to send"}</small></strong></li>
            ))}</ul>
          )}
        </section>
      </div>

      {r.canteens.length > 0 && (
        <form className="ad-card ad-form is-static ad-gap" aria-label="Record a payout" onSubmit={(event) => { const { form, text } = read(event); void act(() => add({ data: { kind: "settlement", canteenId: text("canteen"), amount: Number(text("amount")), reference: text("reference"), day: text("day") } }), "Payout recorded.").then((ok) => ok && form.reset()); }}>
          <h3>Record a payout to a canteen</h3>
          <p className="is-wide">Send the money from your bank first. This only records it; HUNGRY Z does not move money.</p>
          <label>Canteen<select name="canteen" className="rd-input" required defaultValue=""><option value="" disabled>Choose</option>{r.canteens.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Amount ₹<input name="amount" type="number" inputMode="numeric" min={1} required className="rd-input" /></label>
          <label>Bank reference (UTR)<input name="reference" required minLength={4} maxLength={60} className="rd-input" /></label>
          <label>Date<input name="day" type="date" required max={today()} defaultValue={today()} className="rd-input" /></label>
          <button className="rd-btn is-wide" disabled={busy}>{busy ? "Saving…" : "Record payout"}</button>
        </form>
      )}
      {data.settlements.length > 0 && (
        <ul className="ad-rows ad-gap" aria-label="Payouts">{data.settlements.map((s) => (
          <li key={s.id}><span className="ad-row-icon" aria-hidden="true"><Landmark /></span><div><p><b data-no-translate>{nameOf.get(s.canteen_id) ?? "Canteen"}</b> · {rupees(s.amount)}</p><p className="fx-note">{subscriptionDate(s.paid_on)} · <span data-no-translate>{s.bank_reference}</span></p></div>
            <div className="ad-row-end"><button type="button" className="oz-round" aria-label={`Delete payout ${s.bank_reference}`} onClick={() => erase("settlement", s.id, `The payout of ${rupees(s.amount)}`)}><Trash2 aria-hidden="true" /></button></div></li>
        ))}</ul>
      )}

      <form className="ad-card ad-form is-static ad-gap" aria-label="Add an expense" onSubmit={(event) => { const { form, text } = read(event); void act(() => add({ data: { kind: "expense", category: text("category") as keyof typeof CATEGORIES, amount: Number(text("amount")), note: text("note"), day: text("day") } }), "Expense added.").then((ok) => ok && form.reset()); }}>
        <h3>Add an expense</h3>
        <label>Type<select name="category" className="rd-input" defaultValue="hosting">{Object.entries(CATEGORIES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Amount ₹<input name="amount" type="number" inputMode="numeric" min={1} required className="rd-input" /></label>
        <label>Date<input name="day" type="date" required max={today()} defaultValue={today()} className="rd-input" /></label>
        <label>Note<input name="note" maxLength={200} placeholder="Optional" className="rd-input" /></label>
        <button className="rd-btn is-wide" disabled={busy}>{busy ? "Saving…" : "Add expense"}</button>
      </form>
      {data.expenses.length > 0 && (
        <ul className="ad-rows ad-gap" aria-label="Expenses">{data.expenses.map((x) => (
          <li key={x.id}><span className="ad-row-icon" aria-hidden="true"><Receipt /></span><div><p><b>{CATEGORIES[x.category as keyof typeof CATEGORIES] ?? x.category}</b> · {rupees(x.amount)}</p><p className="fx-note">{subscriptionDate(x.spent_on)}{x.note && <> · <span data-no-translate>{x.note}</span></>}</p></div>
            <div className="ad-row-end"><button type="button" className="oz-round" aria-label={`Delete expense of ${rupees(x.amount)}`} onClick={() => erase("expense", x.id, `The expense of ${rupees(x.amount)}`)}><Trash2 aria-hidden="true" /></button></div></li>
        ))}</ul>
      )}

      {data.settings && <form key={JSON.stringify(data.settings)} className="ad-card ad-form is-static ad-gap" aria-label="Invoice details" onSubmit={(event) => { const { text, on } = read(event); void act(() => saveInvoice({ data: { gstRegistered: on("gst"), gstRate: Number(text("rate")), gstin: text("gstin").toUpperCase(), sellerName: text("name"), sellerAddress: text("address") } }), "Invoice details saved. They apply to new invoices."); }}>
        <h3>Invoice details</h3>
        <p className="is-wide">Add GST only once your business is registered for it. The plan price stays the same and GST is shown inside it.</p>
        <label>Business name<input name="name" required maxLength={120} defaultValue={data.settings.seller_name} className="rd-input" /></label>
        <label>Business address<input name="address" maxLength={300} defaultValue={data.settings.seller_address} className="rd-input" /></label>
        <label>GSTIN<input name="gstin" maxLength={15} defaultValue={data.settings.gstin} placeholder="Leave empty if not registered" className="rd-input ad-upper" /></label>
        <label>GST rate %<input name="rate" type="number" min={0} max={40} step="0.01" required defaultValue={data.settings.gst_rate} className="rd-input" /></label>
        <span className="is-wide"><label className="ad-check"><input type="checkbox" name="gst" defaultChecked={data.settings.gst_registered} /><span>We are registered for GST: show it on invoices</span></label></span>
        <button className="rd-btn is-wide" disabled={busy}>{busy ? "Saving…" : "Save invoice details"}</button>
      </form>}
      {ask && <AskDialog ask={ask} onClose={() => setAsk(null)} />}
    </>
  );
}
