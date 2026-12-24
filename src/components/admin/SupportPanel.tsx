import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CheckCheck, MessageSquare, Send, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { EmailLink, Empty, Facts, Loading, Notice, SearchBox, Status, useSearch, when } from "@/components/admin/AdminKit";
import { markSupportRequestsSeen, replySupportRequest, setSupportRequestClosed } from "@/lib/hungry.functions";
import { cn } from "@/lib/utils";

type SupportRow = {
  id: string; category: string; description: string; order_number: string; rating: number | null; sender_name: string; sender_email: string; sender_role: string; canteen_id: string | null;
  status: string; reply: string | null; replied_at: string | null; created_at: string; email_status: string; email_sent_at: string | null; seen_at: string | null; canteens: { name: string; code: string } | null;
};
/** Ratings and feedback need no answer, so they are kept apart from questions that do. */
export const isFeedback = (r: { category: string }) => r.category === "Rate Us" || r.category === "Feedback";
const FILTERS = [
  { id: "all", label: "All", has: () => true },
  { id: "unread", label: "Unread", has: (r: SupportRow) => !r.seen_at },
  { id: "open", label: "Needs an answer", has: (r: SupportRow) => r.status === "open" && !isFeedback(r) },
  { id: "answered", label: "Answered", has: (r: SupportRow) => r.status === "answered" },
  { id: "closed", label: "Closed", has: (r: SupportRow) => r.status === "closed" },
  { id: "feedback", label: "Ratings and feedback", has: isFeedback },
] as const;
const STATUS_LOOK: Record<string, [string, string]> = { open: ["pending", "Open"], answered: ["approved", "Answered"], closed: ["ended", "Closed"] };

type OrderRow = { order_number: string; total: number; lines: unknown };
const orderText = (o: OrderRow) => [(Array.isArray(o.lines) ? (o.lines as { name?: string; qty?: number }[]) : []).map((l) => `${l.qty ?? 1} × ${l.name ?? "item"}`).join(", "), `₹${o.total}`].filter(Boolean).join(" · ");
/** Whether the alert for this message reached the admin inbox. Before 0051, ratings and feedback were marked sent without a time. */
const emailText = (r: SupportRow) => r.email_sent_at ? `Sent ${when(r.email_sent_at)}` : r.email_status === "pending" ? "Not sent yet. It is tried again automatically." : r.email_status === "failed" ? "Could not be sent. See the Email log." : "Not sent";

/** Admin > Support: every message sent from a dashboard, as it arrives, with its answer. */
export function SupportPanel({ version = 0, onChanged }: { version?: number; onChanged: () => Promise<void> }) {
  const markSeen = useServerFn(markSupportRequestsSeen), answer = useServerFn(replySupportRequest), close = useServerFn(setSupportRequestClosed);
  const [rows, setRows] = useState<SupportRow[] | null>(null);
  const [orders, setOrders] = useState<Record<string, OrderRow>>({});
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [writing, setWriting] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("support_requests").select("*, canteens(name, code)").order("created_at", { ascending: false }).limit(1000);
    setFailed(!!error);
    if (error) return setRows((current) => current ?? []);
    const messages = (data ?? []) as unknown as SupportRow[];
    setRows(messages);
    const numbers = [...new Set(messages.map((r) => r.order_number).filter(Boolean))];
    if (!numbers.length) return;
    const { data: found } = await supabase.from("orders").select("order_number, total, lines").in("order_number", numbers);
    setOrders(Object.fromEntries(((found ?? []) as OrderRow[]).map((o) => [o.order_number, o])));
  }, []);
  useEffect(() => {
    void load();
    const channel = supabase.channel(`admin-support-${Math.random().toString(36).slice(2)}`).on("postgres_changes", { event: "*", schema: "public", table: "support_requests" }, () => void load()).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);
  // The dashboard notices new activity by itself, and when the screen is opened again after a break.
  useEffect(() => { if (version) void load(); }, [version, load]);
  const unread = (rows ?? []).filter((r) => !r.seen_at).map((r) => r.id);
  const within = (id: string) => (rows ?? []).filter(FILTERS.find((f) => f.id === id)!.has);
  const { query, setQuery, found } = useSearch(within(filter), (r) => `${r.sender_name} ${r.sender_email} ${r.sender_role} ${r.order_number} ${r.canteens?.name ?? ""} ${r.canteens?.code ?? ""} ${r.category} ${r.description}`);

  async function act(id: string, run: () => Promise<string>) {
    setBusy(id);
    setMessage("");
    try {
      setMessage(await run());
      setWriting(null);
      await Promise.all([load(), onChanged()]);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message.replace(/^\[.*?"message": "([^"]+)".*$/s, "$1") : "Action failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Notice>{message}</Notice>
      {failed && <p role="alert" className="rd-notice ad-notice">Messages could not be loaded. <button type="button" onClick={() => void load()}>Try again</button></p>}
      <div className="oz-chips ad-chips" role="group" aria-label="Show messages">
        {FILTERS.map((f) => <button key={f.id} type="button" className={cn("oz-chip", filter === f.id && "is-on")} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}{!!rows && within(f.id).length > 0 && ` · ${within(f.id).length}`}</button>)}
        {unread.length > 0 && <button type="button" className="oz-chip" disabled={busy !== null} onClick={() => void act("all", async () => { await markSeen({ data: { ids: unread } }); return "All messages are marked as read."; })}><CheckCheck aria-hidden="true" className="mr-1 inline h-4 w-4" />Mark all read</button>}
      </div>
      {(rows?.length ?? 0) > 5 && <SearchBox label="Search messages" value={query} onChange={setQuery} />}
      {!rows ? <Loading /> : !found.length ? <Empty icon={MessageSquare} title={query ? "No message matches" : filter === "open" ? "Everything is answered" : "No messages here"} text={query || filter !== "open" ? "" : "Messages from customers, canteen owners and staff appear here."} /> : (
        <div className="ad-list is-two oz-stagger">
          {found.map((r) => {
            const [look, label] = STATUS_LOOK[r.status] ?? STATUS_LOOK["open"]!;
            return (
              <article key={r.id} className="ad-card">
                <header>
                  <div><h3>{r.category}</h3><p><span data-no-translate>{r.sender_name}</span> · <span className="capitalize">{r.sender_role}</span></p></div>
                  {r.seen_at ? <Status status={look}>{label}</Status> : <Status status="rejected">Unread</Status>}
                </header>
                {!!r.rating && <p className="ad-stars" role="img" aria-label={`${r.rating} out of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden="true" className={n <= r.rating! ? "is-on" : undefined} />)}</p>}
                <p className="ad-quote ad-message" data-no-translate>{r.description}</p>
                <Facts items={[
                  ["Sent", when(r.created_at)],
                  ...(r.order_number ? [["Order ID", <span className="ad-id">{r.order_number}</span>] as const] : []),
                  ...(orders[r.order_number] ? [["Order", <span data-no-translate>{orderText(orders[r.order_number]!)}</span>] as const] : []),
                  ...(r.canteens ? [["Canteen", <span data-no-translate>{r.canteens.name} · {r.canteens.code}</span>] as const] : []),
                  ...(r.sender_email ? [["Email", <EmailLink email={r.sender_email} />, "wide"] as const] : [["Email", "None. The answer shows in the app."] as const]),
                  ["Email alert", emailText(r)],
                  ...(r.replied_at ? [["Answered", when(r.replied_at)] as const] : []),
                ]} />
                {r.reply && <div className="ad-reply"><b>Your answer</b><p data-no-translate>{r.reply}</p></div>}
                {writing === r.id ? (
                  <form className="ad-answer" onSubmit={(event) => {
                    event.preventDefault();
                    const reply = String(new FormData(event.currentTarget).get("reply") ?? "").trim();
                    void act(r.id, async () => {
                      const { emailed } = await answer({ data: { id: r.id, reply } });
                      return emailed ? "Answer sent by email and in the app." : r.sender_email ? "The answer is in the app, but the email could not be sent. See the Email log." : "Answer sent in the app.";
                    });
                  }}>
                    <textarea name="reply" className="rd-input" rows={4} required minLength={2} maxLength={3000} autoFocus aria-label="Your answer" placeholder="Write your answer" />
                    <div className="ad-actions"><button type="submit" className="rd-btn" disabled={busy !== null}><Send aria-hidden="true" />{busy === r.id ? "Sending…" : "Send answer"}</button><button type="button" className="rd-btn-outline" onClick={() => setWriting(null)}>Cancel</button></div>
                  </form>
                ) : (
                  <div className="ad-actions">
                    {!r.seen_at && <button type="button" className="rd-btn-outline" disabled={busy !== null} onClick={() => void act(r.id, async () => { await markSeen({ data: { ids: [r.id] } }); return "Marked as read."; })}>Mark as read</button>}
                    <button type="button" className={r.status === "open" && !isFeedback(r) ? "rd-btn" : "rd-btn-outline"} disabled={busy !== null} onClick={() => setWriting(r.id)}>{r.reply ? "Answer again" : "Answer"}</button>
                    <button type="button" className="rd-btn-outline" disabled={busy !== null} onClick={() => void act(r.id, async () => { await close({ data: { id: r.id, closed: r.status !== "closed" } }); return r.status === "closed" ? "Message reopened." : "Message closed."; })}>{r.status === "closed" ? "Reopen" : "Close"}</button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
