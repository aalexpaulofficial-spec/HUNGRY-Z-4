import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { updateFacultyEventLogo } from "@/lib/hungry.functions";
import { FACULTY_EVENT_LOGO_BUCKET, facultyEventLogoObjectPath, getFacultyEventLogoUrls } from "@/lib/faculty-event-logos";
import { createCroppedEventLogoFile } from "@/components/foodexa/FacultyEventLogo";
import { useBackStep } from "@/lib/back-nav";
import { useScreenBack } from "@/lib/phone-back";
import { foodImage } from "@/lib/foodexa-images";
import type { FoodAmounts } from "@/lib/faculty-event-flow";
import type { EventImage } from "@/components/events/EventImageField";

export type EventRow = {
  id: string; faculty_user_id: string; organizer: string; canteen_id: string; name: string; event_code: string | null; serial_number: number;
  category: string; description: string; event_date: string | null; event_time: string | null; venue: string;
  food_requirements: FoodAmounts; custom_food_request: string; food_request_message: string; faculty_budget: number | null; faculty_note: string; canteen_note: string;
  initial_capacity: number; approved_capacity: number; estimated_budget: number; food_confirmation: { quantities?: FoodAmounts; prices?: FoodAmounts };
  served_food_quantities: FoodAmounts; served_food_updated_at: string | null; event_logo_path: string | null; status: string; completed_at: string | null; created_at: string; updated_at: string;
};
export type EventToken = { id: string; event_id: string; status: string; token_number: string; distributed: boolean; collected_at: string | null };
export type PlaceRequest = { id: string; event_id: string; additional_tokens: number; proposed_capacity: number; revised_food_quantities: FoodAmounts; status: string; canteen_note: string; created_at: string };
export type ExtraTokenRequest = { id: string; event_id: string; requested_count: number; status: string };
export type EventDish = { id: string; name: string; price: number; image: string | null; category: string };

/** Every token of the canteen. The database gives at most 1,000 rows at a time, and one event can have more. */
async function loadTokens(canteenId: string) {
  const rows: EventToken[] = [];
  for (;;) {
    const { data, error } = await supabase.from("faculty_event_tokens").select("id,event_id,status,token_number,distributed,collected_at").eq("canteen_id", canteenId).order("created_at").order("id").range(rows.length, rows.length + 999);
    if (error) return { data: null, error };
    rows.push(...(data as EventToken[]));
    if (data.length < 1000) return { data: rows, error: null };
  }
}

/** The events this person manages, always current. The database decides which rows each side may read. */
export function useEventDesk(canteenId: string) {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const [places, setPlaces] = useState<PlaceRequest[]>([]);
  const [extraTokens, setExtraTokens] = useState<ExtraTokenRequest[]>([]);
  const [tokens, setTokens] = useState<EventToken[]>([]);
  const [menu, setMenu] = useState<EventDish[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const [eventRows, placeRows, tokenRows, dishes, extraRows] = await Promise.all([
      supabase.from("faculty_events").select("*").eq("canteen_id", canteenId).is("archived_at", null).order("created_at", { ascending: false }),
      supabase.from("faculty_event_capacity_requests").select("*").order("created_at", { ascending: false }),
      loadTokens(canteenId),
      supabase.from("menu_items").select("id,name,price,image,category").eq("canteen_id", canteenId).eq("available", true).order("category").order("name"),
      supabase.from("faculty_event_token_requests").select("id,event_id,requested_count,status").eq("status", "pending"),
    ]);
    if (eventRows.data) {
      const rows = eventRows.data as unknown as EventRow[];
      setEvents(rows);
      const urls = await getFacultyEventLogoUrls(rows.map((event) => event.event_logo_path));
      setPictures(Object.fromEntries(rows.flatMap((event) => event.event_logo_path && urls[event.event_logo_path] ? [[event.id, urls[event.event_logo_path]!]] : [])));
    }
    if (placeRows.data) setPlaces(placeRows.data as unknown as PlaceRequest[]);
    if (tokenRows.data) setTokens(tokenRows.data);
    if (extraRows.data) setExtraTokens(extraRows.data as ExtraTokenRequest[]);
    if (dishes.data) setMenu(dishes.data.map((dish) => ({ ...dish, image: foodImage(dish.image) ?? null })));
    setFailed(!!(eventRows.error || placeRows.error || tokenRows.error || dishes.error));
    setLoading(false);
  }, [canteenId]);

  useEffect(() => {
    void load();
    // Creating 100 tokens sends 100 signals. One reload is enough for all of them.
    let waiting = 0;
    const changed = () => { window.clearTimeout(waiting); waiting = window.setTimeout(() => void load(), 250); };
    const mine = `canteen_id=eq.${canteenId}`;
    const channel = supabase.channel(`event-desk-${canteenId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_events", filter: mine }, changed)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_capacity_requests" }, changed)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_token_requests" }, changed)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_tokens", filter: mine }, changed)
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items", filter: mine }, changed)
      .subscribe();
    const back = () => { if (document.visibilityState === "visible") changed(); };
    document.addEventListener("visibilitychange", back);
    // A safety net for a connection that dropped without saying so.
    const retry = window.setInterval(() => void load(), 20_000);
    return () => { window.clearTimeout(waiting); window.clearInterval(retry); document.removeEventListener("visibilitychange", back); void supabase.removeChannel(channel); };
  }, [canteenId, load]);

  const tokensByEvent = useMemo(() => {
    const grouped = new Map<string, EventToken[]>();
    for (const token of tokens) { const list = grouped.get(token.event_id); if (list) list.push(token); else grouped.set(token.event_id, [token]); }
    for (const list of grouped.values()) list.sort((a, b) => a.token_number.localeCompare(b.token_number));
    return grouped;
  }, [tokens]);
  return { events, pictures, places, extraTokens, menu, loading, failed, reload: load, tokensOf: (eventId: string) => tokensByEvent.get(eventId) ?? [] };
}
export type EventDesk = ReturnType<typeof useEventDesk>;

export function countTokens(event: Pick<EventRow, "approved_capacity">, tokens: EventToken[]) {
  const given = tokens.filter(({ status }) => status !== "cancelled").length;
  return { places: event.approved_capacity, given, served: tokens.filter(({ status }) => status === "collected").length, left: Math.max(0, event.approved_capacity - given) };
}

type SaveLogo = (input: { data: { eventId: string; imagePath: string | null } }) => ReturnType<typeof updateFacultyEventLogo>;
/** Saves, replaces or removes the picture of an event. Throws when it could not. */
export async function saveEventImage(userId: string, eventId: string, image: EventImage, saveLogo: SaveLogo) {
  if (image && "saved" in image) return;
  const files = supabase.storage.from(FACULTY_EVENT_LOGO_BUCKET);
  let path: string | null = null;
  if (image) {
    const picture = await createCroppedEventLogoFile(image.file, image.crop);
    path = facultyEventLogoObjectPath(userId, eventId, picture);
    const { error } = await files.upload(path, picture, { contentType: picture.type, cacheControl: "3600", upsert: false });
    if (error) throw error;
  }
  try {
    const { oldPath } = await saveLogo({ data: { eventId, imagePath: path } });
    if (oldPath) await files.remove([oldPath]);
  } catch (error) {
    if (path) await files.remove([path]);
    throw error;
  }
}

/** Runs one action at a time and keeps its result, so that a double tap never sends anything twice. */
export function useEventAction() {
  const running = useRef(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = useCallback(async (key: string, action: () => Promise<string | void>, otherwise: string) => {
    if (running.current) return false;
    running.current = true;
    setBusy(key); setNote(null);
    try {
      const text = await action();
      if (text) setNote({ ok: true, text });
      return true;
    } catch (error) {
      setNote({ ok: false, text: error instanceof Error && error.message ? error.message : otherwise });
      return false;
    } finally {
      running.current = false;
      setBusy("");
    }
  }, []);
  return { busy, note, setNote, run };
}

/** Back closes the screen on top: with the phone's own Back in the faculty app, and with the dashboard's Back for the canteen. */
export function useEventBack(side: "faculty" | "canteen", open: boolean, back: () => void) {
  useScreenBack(side === "faculty" && open, back);
  useBackStep(side === "canteen" && open, back);
}
