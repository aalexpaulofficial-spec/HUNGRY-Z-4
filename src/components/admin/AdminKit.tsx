import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, KeyRound, Search, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const when = (value: string) => new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

const GOOD = new Set(["approved", "captured", "sent", "processed"]);
const BAD = new Set(["rejected", "failed"]);
/** Status label; `status` picks the colour, `children` can say it in friendlier words. */
export function Status({ status, children }: { status: string; children?: ReactNode }) {
  return <span className={cn("ad-status", GOOD.has(status) && "is-good", BAD.has(status) && "is-bad")}>{children ?? status}</span>;
}

export function Notice({ children }: { children: ReactNode }) {
  return children ? <p role="status" className="rd-notice ad-notice">{children}</p> : null;
}

export function Empty({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text?: string }) {
  return (
    <div className="rd-empty">
      <span className="rd-empty-icon" aria-hidden="true"><Icon /></span>
      <p>{title}</p>
      {text && <p>{text}</p>}
    </div>
  );
}

export function Loading() {
  return <div className="ad-list" role="status" aria-label="Loading">{[0, 1, 2].map((i) => <div key={i} className="ad-skeleton" />)}</div>;
}

/** If an address is too long even for a whole row, it breaks before the @ and not inside a word. */
export function EmailLink({ email }: { email: string }) {
  const at = email.lastIndexOf("@");
  return <a href={`mailto:${email}`}>{email.slice(0, Math.max(at, 0))}<wbr />{email.slice(Math.max(at, 0))}</a>;
}

/** "wide" gives a long value, such as an email address, a row of its own so it stays on one line. */
export function Facts({ items }: { items: readonly (readonly [string, ReactNode, "wide"?])[] }) {
  return <dl className="ad-facts">{items.map(([label, value, wide]) => <div key={label} className={wide && "is-wide"}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

/** Small client-side search over the rows already on screen. */
export function useSearch<T>(rows: T[], text: (row: T) => string) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  return { query, setQuery, found: q ? rows.filter((row) => text(row).toLowerCase().includes(q)) : rows };
}
export function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <div className="ad-search"><Search aria-hidden="true" /><input type="search" aria-label={label} placeholder={label} value={value} onChange={(event) => onChange(event.target.value)} data-no-draft /></div>;
}

export type Ask = { title: string; text: string; confirm: string; note?: string; /** The shortest note that is accepted. */ noteNeeded?: number; run: (note: string) => Promise<void> };
/** Confirmation for actions that email someone, move money or can't be undone. Nothing runs if it is closed. */
export function AskDialog({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const [note, setNote] = useState("");
  const id = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    cancel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab" || !box.current) return;
      const stops = [...box.current.querySelectorAll<HTMLElement>("button, textarea")];
      const first = stops[0], last = stops[stops.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.({ preventScroll: true }); };
  }, [onClose]);
  return createPortal(
    <div className="hz-rd-portal oz-modal ad-modal" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={box} role="alertdialog" aria-modal="true" aria-labelledby={`${id}t`} aria-describedby={`${id}d`} className="rd-dialog ad-dialog">
        <button type="button" onClick={onClose} aria-label="Close" className="oz-x"><X aria-hidden="true" /></button>
        <h2 id={`${id}t`}>{ask.title}</h2>
        <p id={`${id}d`}>{ask.text}</p>
        {ask.note && <textarea className="rd-input" rows={3} maxLength={300} aria-label={ask.note} placeholder={ask.note} value={note} onChange={(event) => setNote(event.target.value)} data-no-draft />}
        <div className="ad-dialog-actions">
          <button ref={cancel} type="button" className="rd-btn-outline" onClick={onClose}>Cancel</button>
          <button type="button" className="rd-btn" disabled={!!ask.noteNeeded && note.trim().length < ask.noteNeeded} onClick={() => { onClose(); void ask.run(note.trim()); }}>{ask.confirm}</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

/** A value with a copy button. `children` can show it in another way, such as a link. */
export function CopyCode({ label, value, plain = false, children }: { label: string; value: string; plain?: boolean; children?: ReactNode }) {
  const [state, setState] = useState<"" | "Copied" | "Couldn't copy">("");
  return (
    <span className="ad-copy">
      {children ?? <span className={plain ? "ad-id" : "ad-code"} data-no-translate>{value}</span>}
      <button type="button" aria-label={`Copy ${label}`} onClick={() => {
        void navigator.clipboard.writeText(value).then(() => setState("Copied"), () => setState("Couldn't copy")).finally(() => window.setTimeout(() => setState(""), 1800));
      }}>{state === "Copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}<span role="status">{state || "Copy"}</span></button>
    </span>
  );
}

export type NewCode = { canteen: string; email: string; emailSent: boolean; ownerLoginId: string; ownerLoginCode: string; canteenCode?: string };
/** Shows a new Owner Password Code once. It lives only in this window's memory and is gone when the window closes. */
export function NewCodeDialog({ made, onClose }: { made: NewCode; onClose: () => void }) {
  const id = useId();
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !box.current) return;
      const stops = [...box.current.querySelectorAll<HTMLElement>("button")], first = stops[0], last = stops[stops.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.({ preventScroll: true }); };
  }, []);
  // Tapping outside or pressing Escape does not close it, because the code cannot be shown a second time.
  return createPortal(
    <div className="hz-rd-portal oz-modal ad-modal">
      <section ref={box} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby={`${id}t`} aria-describedby={`${id}d`} className="rd-dialog ad-dialog">
        <span className="ad-key" aria-hidden="true"><KeyRound /></span>
        <h2 id={`${id}t`}>New Owner Password Code</h2>
        <p id={`${id}d`}>For {made.canteen}. Copy it now: for security it cannot be opened again after you leave this page.</p>
        <dl className="ad-new-code">
          <div className="is-main"><dt>Owner Password Code</dt><dd><CopyCode label="new Owner Password Code" value={made.ownerLoginCode} /></dd></div>
          <div><dt>Canteen Owner ID</dt><dd><CopyCode label="Canteen Owner ID" value={made.ownerLoginId} /></dd></div>
          {made.canteenCode && <div><dt>Canteen code</dt><dd><CopyCode label="canteen code" value={made.canteenCode} /></dd></div>}
        </dl>
        <p className={cn(!made.emailSent && "is-warning")}>{made.emailSent ? `Also emailed to ${made.email}.` : `The email to ${made.email} could not be sent. Share these with the owner privately.`}</p>
        <div className="ad-dialog-actions is-one"><button type="button" className="rd-btn" onClick={onClose}>I have saved it</button></div>
      </section>
    </div>,
    document.body,
  );
}
