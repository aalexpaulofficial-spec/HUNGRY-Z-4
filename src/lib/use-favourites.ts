import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Favourite dishes, saved to the customer's account in Supabase.
 * This device keeps a copy so the heart changes at once, and remembers any change that could not be
 * sent yet (offline, or the table not created yet) so it is sent the next time the app connects.
 */
const idsKey = (userId: string) => `hungry:favourites:${userId}`;
const pendingKey = (userId: string) => `hungry:favourites-pending:${userId}`;

function read<T>(key: string, valid: (value: unknown) => value is T): T | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
    return valid(value) ? value : null;
  } catch { return null; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* The account copy still works. */ }
}
const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === "string");
const isPending = (value: unknown): value is Record<string, boolean> => !!value && typeof value === "object" && !Array.isArray(value);

export function useFavourites(userId: string | undefined) {
  const [ids, setIds] = useState<string[]>([]);
  const local = useRef<{ ids: string[]; pending: Record<string, boolean> }>({ ids: [], pending: {} });
  const queue = useRef<Promise<void>>(Promise.resolve());

  const save = useCallback((next: string[], pending: Record<string, boolean>) => {
    local.current = { ids: next, pending };
    setIds(next);
    if (!userId) return;
    write(idsKey(userId), next);
    write(pendingKey(userId), pending);
  }, [userId]);

  /** Sends waiting changes, then (optionally) reads the account's list. Runs one at a time. */
  const sync = useCallback((user: string, reload: boolean, active: () => boolean) => {
    queue.current = queue.current.then(async () => {
      for (const [id, wanted] of Object.entries(local.current.pending)) {
        if (!active()) return;
        const { error } = wanted
          ? await supabase.from("user_favourites").upsert({ user_id: user, menu_item_id: id }, { onConflict: "user_id,menu_item_id", ignoreDuplicates: true })
          : await supabase.from("user_favourites").delete().eq("user_id", user).eq("menu_item_id", id);
        if (!active()) return;
        const dishGone = error?.code === "23503";
        if (error && !dishGone) return;
        // Tapped again while this was being sent: keep the newer choice waiting.
        if (local.current.pending[id] !== wanted) continue;
        const pending = { ...local.current.pending };
        delete pending[id];
        save(dishGone ? local.current.ids.filter((saved) => saved !== id) : local.current.ids, pending);
      }
      if (!reload) return;
      const { data, error } = await supabase.from("user_favourites").select("menu_item_id").eq("user_id", user).order("created_at", { ascending: false });
      if (error || !data || !active()) return;
      const { pending } = local.current;
      const added = Object.keys(pending).filter((id) => pending[id]);
      save([...added, ...data.map((row) => row.menu_item_id).filter((id) => !(id in pending))], pending);
    }).catch(() => undefined);
  }, [save]);

  useEffect(() => {
    if (!userId) {
      local.current = { ids: [], pending: {} };
      setIds([]);
      return;
    }
    let live = true;
    const active = () => live;
    const saved = read(idsKey(userId), isIds) ?? [];
    // Favourites from before accounts could store them have no pending record: send them all once.
    const pending = read(pendingKey(userId), isPending) ?? Object.fromEntries(saved.map((id) => [id, true]));
    save(saved, pending);
    sync(userId, true, active);
    const refresh = () => { if (document.visibilityState === "visible") sync(userId, true, active); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [save, sync, userId]);

  const toggleFavourite = useCallback((item: { id: string }) => {
    const { ids: current, pending } = local.current;
    const wanted = !current.includes(item.id);
    save(wanted ? [item.id, ...current] : current.filter((id) => id !== item.id), { ...pending, [item.id]: wanted });
    if (userId) sync(userId, false, () => true);
  }, [save, sync, userId]);

  return { favourites: ids, toggleFavourite };
}
