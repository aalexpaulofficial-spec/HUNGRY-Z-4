import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown } from "lucide-react";
import { decideFacultyApproval, listFacultyApprovals, type AdminFaculty } from "@/lib/hungry.functions";
import { AskDialog, EmailLink, Facts, Status, when, type Ask } from "@/components/admin/AdminKit";

const WORDS = { waiting: "Waiting", approved: "Approved", rejected: "Not approved" } as const;
/** Faculty members are confirmed once, because anyone can choose "Faculty" when they register. */
export function FacultyApprovals({ version }: { version: number }) {
  const list = useServerFn(listFacultyApprovals);
  const decide = useServerFn(decideFacultyApproval);
  const [rows, setRows] = useState<AdminFaculty[]>([]);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const load = useCallback(() => list().then(setRows, () => setProblem("Faculty members could not be loaded.")), [list]);
  useEffect(() => { void load(); }, [load, version]);
  async function save(row: AdminFaculty, approve: boolean) {
    setBusy(row.user_id); setProblem("");
    try { await decide({ data: { userId: row.user_id, approve } }); await load(); }
    catch (cause) { setProblem(cause instanceof Error ? cause.message : "Could not save this. Please try again."); }
    finally { setBusy(""); }
  }
  const stop = (row: AdminFaculty) => setAsk({ title: `Reject ${row.full_name}?`, text: "This person can't send event requests. Events that already exist stay as they are. You can approve them later.", confirm: "Reject", run: () => save(row, false) });
  const card = (row: AdminFaculty) => (
    <article key={row.user_id} className="ad-card" aria-label={row.full_name}>
      <header><div><h3>{row.full_name}</h3><p>{row.canteen_name ? `${row.canteen_name} · ${row.university_name}` : "No canteen joined yet"}</p></div><Status status={row.status}>{WORDS[row.status]}</Status></header>
      <Facts items={[["Email", <EmailLink key="email" email={row.email} />, "wide"], ["Registration number", row.registration_number || "Not given"], ["Asked", when(row.requested_at)]]} />
      <div className="ad-actions">
        {row.status !== "approved" && <button type="button" className="rd-btn" disabled={!!busy} onClick={() => void save(row, true)}>Approve</button>}
        {row.status !== "rejected" && <button type="button" className="rd-btn-outline" disabled={!!busy} onClick={() => stop(row)}>Reject</button>}
      </div>
    </article>
  );
  const waiting = rows.filter((row) => row.status === "waiting"), done = rows.filter((row) => row.status !== "waiting");
  return (
    <section aria-label="Faculty members">
      {problem && <p role="alert" className="rd-form-error">{problem}</p>}
      {waiting.length > 0 && <><h2 className="fx-h">Faculty members waiting for approval</h2><div className="ad-list is-two">{waiting.map(card)}</div></>}
      {done.length > 0 && <details className="ad-more"><summary>{`Faculty members (${done.length})`}<ChevronDown aria-hidden="true" /></summary><div className="ad-list is-two">{done.map(card)}</div></details>}
      {ask && <AskDialog ask={ask} onClose={() => setAsk(null)} />}
    </section>
  );
}
