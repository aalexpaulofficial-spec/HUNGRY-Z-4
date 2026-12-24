import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { listPublishedFacultyEventCards } from "@/lib/hungry.functions";

export type FacultyEventCard = {
  id: string;
  serial_number: number;
  name: string;
  description: string;
  category: string;
  event_date: string | null;
  event_time: string | null;
  participants: number;
  venue: string;
  event_logo_url: string | null;
};

/**
 * The published events of a canteen, kept up to date. The database only signals that something changed;
 * the server then decides what this faculty member may see. `revision` goes up with every signal.
 */
export function useFacultyEvents(canteenId: string | null | undefined, enabled = true) {
  const [events, setEvents] = useState<FacultyEventCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const listEvents = useServerFn(listPublishedFacultyEventCards);

  const load = useCallback(async () => {
    if (!canteenId) return;
    try {
      setEvents(await listEvents({ data: { canteenId } }));
      setError("");
    } catch {
      setError("Could not load published events. Reconnecting…");
    } finally {
      setLoading(false);
    }
  }, [canteenId, listEvents]);

  useEffect(() => {
    if (!canteenId || !enabled) { setEvents([]); return; }
    void load();
    const changed = () => { setRevision((current) => current + 1); void load(); };
    const channel = supabase.channel(`faculty-events-${canteenId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_signals", filter: `canteen_id=eq.${canteenId}` }, changed)
      .subscribe();
    const onReturn = () => { if (document.visibilityState === "visible") changed(); };
    document.addEventListener("visibilitychange", onReturn);
    // Only a safety net, for a phone whose live connection dropped.
    const retry = window.setInterval(changed, 60_000);
    return () => { window.clearInterval(retry); document.removeEventListener("visibilitychange", onReturn); void supabase.removeChannel(channel); };
  }, [canteenId, enabled, load]);

  return { events, loading, error, revision };
}
