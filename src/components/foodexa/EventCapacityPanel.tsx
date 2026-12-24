import { confirmInLanguage, dashboardDate } from "@/lib/dashboard-language";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, CircleX, Clock3, Coins, Layers3, List, MapPin, Store, Ticket, Trash2, Utensils, UsersRound, Wallet, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { collectFacultyEventToken, completeFacultyEvent, createCanteenEvent, createFacultyEvent, deleteFacultyEvent, publishFacultyEvent, requestFacultyEventCapacity, resolveAdditionalFacultyEventTokens, resolveFacultyEventCapacity, reviewFacultyEventQuotation, reviewFacultyEventRequest, submitFacultyEventQuotation, updateFacultyEvent, updateFacultyEventLogo, updateFacultyEventServedQuantities } from "@/lib/hungry.functions";
import { FACULTY_EVENT_LOGO_BUCKET, FACULTY_EVENT_LOGO_MAX_BYTES, facultyEventLogoObjectPath, getFacultyEventLogoUrls } from "@/lib/faculty-event-logos";
import { createCroppedEventLogoFile, EventLogoCropAdjust, EventLogoImage, type EventLogoCrop } from "@/components/foodexa/FacultyEventLogo";
import { canEditFacultyEvent } from "@/lib/faculty-event-access";
import { formatFacultyEventSerial } from "@/lib/faculty-event-serial";
import { originallyRequestedQuantity } from "@/lib/faculty-event-quantities";
import { decorativeFoodImage, foodImage } from "@/lib/foodexa-images";

type EventRow = {
  id: string; faculty_user_id: string; organizer: string; canteen_id: string; name: string; event_code: string; serial_number: number; token_prefix: string;
  description: string; event_date: string | null; venue: string; food_request_message: string; faculty_note: string; archived_at: string | null;
  food_requirements: Record<string, number>; initial_capacity: number; approved_capacity: number; estimated_budget: number;
  served_food_quantities: Record<string, number>; served_food_updated_at: string | null; event_logo_path: string | null; status: string; canteen_note: string;
  food_confirmation: { quantities?: Record<string, number>; prices?: Record<string, number> }; created_at: string;
};
type RequestRow = {
  id: string; event_id: string; additional_tokens: number; proposed_capacity: number; revised_food_quantities: Record<string, number>;
  status: string; canteen_note: string; created_at: string;
};
type TokenRow = { id: string; event_id: string; status: string; token_number: string; customer_id: string; created_at: string };
type StudentTokenRequest = { id: string; event_id: string; requester_user_id: string; requested_count: number; status: string; canteen_note: string; created_at: string };
type EventMenuItem = { id: string; name: string; price: number; image: string | null; category: string; stock: number | null };
type ManualQuotationItem = { name: string; quantity: string; price: string };

/** Every token of the canteen. The database gives at most 1,000 rows at a time, and one event can have more. */
async function loadTokens(canteenId: string) {
  const rows: TokenRow[] = [];
  for (;;) {
    const { data, error } = await supabase.from("faculty_event_tokens").select("id,event_id,status,token_number,customer_id,created_at").eq("canteen_id", canteenId).order("created_at").order("id").range(rows.length, rows.length + 999);
    if (error) return { data: null, error };
    rows.push(...(data as TokenRow[]));
    if (data.length < 1000) return { data: rows, error: null };
  }
}

export function EventCapacityPanel({ mode, canteenId, canteenName, userId }: { mode: "faculty" | "canteen"; canteenId: string; canteenName: string; userId?: string }) {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [eventLogoUrls, setEventLogoUrls] = useState<Record<string, string>>({});
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [studentTokenRequests, setStudentTokenRequests] = useState<StudentTokenRequest[]>([]);
  const [name, setName] = useState("");
  const [eventCode, setEventCode] = useState("");
  const [capacity, setCapacity] = useState("100");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [venue, setVenue] = useState("");
  const [foodRequestMessage, setFoodRequestMessage] = useState("");
  const [eventLogoFile, setEventLogoFile] = useState<File | null>(null);
  const [eventLogoPreview, setEventLogoPreview] = useState("");
  const [eventLogoCrop, setEventLogoCrop] = useState<EventLogoCrop | null>(null);
  const eventLogoInput = useRef<HTMLInputElement>(null);
  const [additional, setAdditional] = useState<Record<string, string>>({});
  const [foodSelection, setFoodSelection] = useState<Record<string, number>>({});
  const [editFoodSelection, setEditFoodSelection] = useState<Record<string, Record<string, number>>>({});
  const [confirmedFoodSelection, setConfirmedFoodSelection] = useState<Record<string, Record<string, number>>>({});
  const [confirmedPrices, setConfirmedPrices] = useState<Record<string, Record<string, string>>>({});
  const [manualQuotationItems, setManualQuotationItems] = useState<Record<string, ManualQuotationItem[]>>({});
  const [servedFoodSelection, setServedFoodSelection] = useState<Record<string, Record<string, number>>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [menuPrices, setMenuPrices] = useState<Record<string, number>>({});
  const [menuItems, setMenuItems] = useState<EventMenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuDialogOpen, setMenuDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [creating, setCreating] = useState(false);
  const [tokenSearch, setTokenSearch] = useState<Record<string, string>>({});
  const create = useServerFn(createFacultyEvent);
  const createForFaculty = useServerFn(createCanteenEvent);
  const complete = useServerFn(completeFacultyEvent);
  const updateEventLogo = useServerFn(updateFacultyEventLogo);
  const requestCapacity = useServerFn(requestFacultyEventCapacity);
  const resolveStudentTokens = useServerFn(resolveAdditionalFacultyEventTokens);
  const resolve = useServerFn(resolveFacultyEventCapacity);
  const review = useServerFn(reviewFacultyEventRequest);
  const publish = useServerFn(publishFacultyEvent);
  const updateDetails = useServerFn(updateFacultyEvent);
  const quoteEvent = useServerFn(submitFacultyEventQuotation);
  const reviewQuotation = useServerFn(reviewFacultyEventQuotation);
  const collectToken = useServerFn(collectFacultyEventToken);
  const saveServed = useServerFn(updateFacultyEventServedQuantities);
  const archiveEvent = useServerFn(deleteFacultyEvent);
  const handleLogoCropChange = useCallback((crop: EventLogoCrop | null) => setEventLogoCrop(crop), []);

  const load = useCallback(async () => {
    const [eventResult, requestResult, tokenResult, menuResult, studentRequestResult] = await Promise.all([
      supabase.from("faculty_events").select("*").eq("canteen_id", canteenId).is("archived_at", null).order("created_at", { ascending: false }),
      supabase.from("faculty_event_capacity_requests").select("*").order("created_at", { ascending: false }),
      loadTokens(canteenId),
      supabase.from("menu_items").select("id,name,price,image,category,stock").eq("canteen_id", canteenId).eq("available", true).order("category").order("name"),
      supabase.from("faculty_event_token_requests").select("id,event_id,requester_user_id,requested_count,status,canteen_note,created_at").order("created_at", { ascending: false }),
    ]);
    if (eventResult.data) {
      const eventRows = eventResult.data as EventRow[];
      setEvents(eventRows);
      const signedUrls = await getFacultyEventLogoUrls(eventRows.map((event) => event.event_logo_path));
      setEventLogoUrls(Object.fromEntries(eventRows.flatMap((event) => event.event_logo_path && signedUrls[event.event_logo_path] ? [[event.id, signedUrls[event.event_logo_path]]] : [])));
    }
    if (requestResult.data) setRequests(requestResult.data as RequestRow[]);
    if (tokenResult.data) setTokens(tokenResult.data);
    if (studentRequestResult.data) setStudentTokenRequests(studentRequestResult.data as StudentTokenRequest[]);
    if (menuResult.data) {
      const items = menuResult.data as EventMenuItem[];
      setMenuItems(items);
      setMenuPrices(Object.fromEntries(items.map((item) => [item.name, item.price])));
    }
    setMenuLoading(false);
    if (eventResult.error || requestResult.error || tokenResult.error || menuResult.error) setLoadError("Event information could not be refreshed. Retrying automatically.");
    else setLoadError("");
  }, [canteenId]);

  useEffect(() => {
    if (!eventLogoFile) { setEventLogoPreview(""); return; }
    const previewUrl = URL.createObjectURL(eventLogoFile);
    setEventLogoPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [eventLogoFile]);

  useEffect(() => {
    void load();
    const channel = supabase.channel(`event-capacity-${mode}-${canteenId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_events", filter: `canteen_id=eq.${canteenId}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_capacity_requests" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_token_requests" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "faculty_event_tokens", filter: `canteen_id=eq.${canteenId}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items", filter: `canteen_id=eq.${canteenId}` }, load)
      .subscribe();
    const retry = window.setInterval(() => void load(), 15000);
    return () => { window.clearInterval(retry); void supabase.removeChannel(channel); };
  }, [canteenId, load, mode]);

  const requestsByEvent = useMemo(() => {
    const grouped = new Map<string, RequestRow[]>();
    for (const request of requests) grouped.set(request.event_id, [...(grouped.get(request.event_id) ?? []), request]);
    return grouped;
  }, [requests]);

  async function createEvent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return; // A double click must not send the event twice.
    setError(""); setMessage("");
    const food = Object.fromEntries(Object.entries(foodSelection).filter(([, quantity]) => quantity > 0));
    if (mode === "faculty" && !Object.keys(food).length && !foodRequestMessage.trim()) return setError("Select at least one food item or enter a message to the canteen.");
    setBusy(true); sending.current = true;
    try {
      const result = mode === "canteen"
        ? await createForFaculty({ data: { canteenId, name, eventCode, description, eventDate, venue, capacity: Number(capacity), food } })
        : await create({ data: { name, eventCode, description, eventDate, venue, foodRequestMessage, initialCapacity: Number(capacity), foodRequirements: food } });
      let logoFailed = false;
      let logoFailureMessage = "";
      if (eventLogoFile) {
        let uploadedPath: string | null = null;
        try {
          if (!userId) throw new Error("Your account is unavailable.");
          const path = facultyEventLogoObjectPath(userId, result.id, eventLogoFile);
          uploadedPath = path;
          let fileToSave = eventLogoFile;
          let originalSourcePath: string | null = null;
          if (eventLogoCrop) {
            originalSourcePath = path.replace(/([^/]+)$/, "source-$1");
            const { error: originalError } = await supabase.storage.from(FACULTY_EVENT_LOGO_BUCKET).upload(originalSourcePath, eventLogoFile, { contentType: eventLogoFile.type, cacheControl: "3600", upsert: false });
            if (originalError) throw originalError;
            fileToSave = await createCroppedEventLogoFile(eventLogoFile, eventLogoCrop);
          }
          uploadedPath = path;
          const { error: uploadError } = await supabase.storage.from(FACULTY_EVENT_LOGO_BUCKET).upload(path, fileToSave, { contentType: fileToSave.type, cacheControl: "3600", upsert: false });
          if (uploadError) throw uploadError;
          const { oldPath } = await updateEventLogo({ data: { eventId: result.id, imagePath: path } });
          if (oldPath) await supabase.storage.from(FACULTY_EVENT_LOGO_BUCKET).remove([oldPath, oldPath.replace(/([^/]+)$/, "source-$1")]);
        } catch (logoError) {
          logoFailed = true;
          if (uploadedPath) await supabase.storage.from(FACULTY_EVENT_LOGO_BUCKET).remove([uploadedPath, uploadedPath.replace(/([^/]+)$/, "source-$1")]);
          logoFailureMessage = mode === "canteen" ? "The event was published, but its picture could not be saved." : logoError instanceof Error ? `The event request was sent, but the logo could not be saved: ${logoError.message}` : "The event request was sent, but the logo could not be saved.";
        }
      }
      if (mode === "canteen") { setMessage(`${formatFacultyEventSerial(result.serial_number)} is published. Share its Event Code ${result.event_code} with the faculty members you invite.`); setCreating(false); }
      else setMessage(`Event request sent to ${canteenName}. ${formatFacultyEventSerial(result.serial_number)} · Event Code: ${result.event_code}. The canteen will review the request and send a quotation.`);
      setName(""); setEventCode(""); setDescription(""); setEventDate(""); setVenue(""); setFoodRequestMessage(""); setFoodSelection({});
      if (!logoFailed) { setEventLogoFile(null); setEventLogoCrop(null); if (eventLogoInput.current) eventLogoInput.current.value = ""; }
      await load();
      if (logoFailureMessage) setError(logoFailureMessage);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not create the event."); }
    finally { setBusy(false); sending.current = false; }
  }

  async function sendCapacityRequest(event: React.FormEvent<HTMLFormElement>, item: EventRow) {
    event.preventDefault(); setError(""); setMessage("");
    setBusy(true);
    try {
      const result = await requestCapacity({ data: { eventId: item.id, additionalTokens: Number(additional[item.id]) } });
      setMessage(`Additional capacity request sent. Proposed capacity: ${result.proposedCapacity}.`);
      setAdditional((current) => ({ ...current, [item.id]: "" }));
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not send the capacity request."); }
    finally { setBusy(false); }
  }

  async function respond(request: RequestRow, approve: boolean) {
    const agreed = events.find((event) => event.id === request.event_id)?.food_confirmation.prices ?? {};
    setError(""); setMessage(""); setBusy(true);
    try {
      let confirmedFoodQuantities: Record<string, number> = {};
      let confirmedFoodPrices: Record<string, number> = {};
      if (approve) {
        confirmedFoodQuantities = Object.fromEntries(Object.entries(confirmedFoodSelection[request.id] ?? request.revised_food_quantities).filter(([, quantity]) => quantity > 0));
        confirmedFoodPrices = Object.fromEntries(Object.keys(confirmedFoodQuantities).map((food) => [food, Number(confirmedPrices[request.id]?.[food] ?? agreed[food] ?? menuPrices[food] ?? 0)]));
        if (Object.values(confirmedFoodQuantities).some((quantity) => !Number.isInteger(quantity) || quantity < 1) || Object.values(confirmedFoodPrices).some((price) => !Number.isFinite(price) || price < 0)) {
          throw new Error("Set a valid quantity and price for every requested food item.");
        }
      }
      const result = await resolve({ data: { requestId: request.id, approve, note: notes[request.id] ?? "", confirmedFoodQuantities, confirmedFoodPrices } });
      setMessage(result.status === "approved" ? "Additional capacity approved and activated." : "Capacity request rejected.");
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not update this request."); }
    finally { setBusy(false); }
  }

  async function respondToStudentTokenRequest(request: StudentTokenRequest, approve: boolean) {
    setError(""); setMessage(""); setBusy(true);
    try {
      const result = await resolveStudentTokens({ data: { requestId: request.id, approve, note: notes[request.id] ?? "" } });
      setMessage(result.status === "approved" ? `${request.requested_count} additional event token${request.requested_count === 1 ? "" : "s"} approved and issued.` : "Additional token request rejected.");
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not update this token request."); }
    finally { setBusy(false); }
  }

  async function reviewEvent(event: EventRow, accept: boolean) {
    setError(""); setMessage(""); setBusy(true);
    try {
      const result = await review({ data: { eventId: event.id, accept, note: notes[event.id] ?? "" } });
      setMessage(result.status === "accepted" ? "Event accepted. Confirm quantities and prices, then publish it." : "Event request rejected.");
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not review this event."); }
    finally { setBusy(false); }
  }

  // A quotation being changed starts from what was sent last, also after a refresh or on another device.
  const quotedPrices = (event: EventRow): Record<string, string> => ({ ...Object.fromEntries(Object.entries(event.food_confirmation.prices ?? {}).map(([food, price]) => [food, String(price)])), ...confirmedPrices[event.id] });
  const quotedManualItems = (event: EventRow): ManualQuotationItem[] => manualQuotationItems[event.id]
    ?? Object.entries(event.food_confirmation.quantities ?? {}).filter(([food]) => !(food in (confirmedFoodSelection[event.id] ?? event.food_requirements)))
      .map(([food, quantity]) => ({ name: food, quantity: String(quantity), price: String(event.food_confirmation.prices?.[food] ?? "") }));

  async function sendQuotation(event: EventRow) {
    setError(""); setMessage(""); setBusy(true);
    try {
      const selectedQuantities = Object.fromEntries(Object.entries(confirmedFoodSelection[event.id] ?? event.food_requirements).filter(([, quantity]) => Number.isInteger(quantity) && quantity > 0));
      const quantities: Record<string, number> = { ...selectedQuantities };
      const prices: Record<string, number> = Object.fromEntries(Object.keys(selectedQuantities).map((food) => [food, Number(quotedPrices(event)[food] ?? menuPrices[food] ?? 0)]));
      const manualLines = quotedManualItems(event).filter((line) => line.name.trim() || line.price.trim());
      const normalizedNames = manualLines.map((line) => line.name.trim());
      if (manualLines.some((line, index) => !normalizedNames[index] || !Number.isInteger(Number(line.quantity)) || Number(line.quantity) < 1 || Number(line.quantity) > 100000 || line.price.trim() === "" || !Number.isInteger(Number(line.price)) || Number(line.price) < 0 || Number(line.price) > 10000000)) {
        throw new Error("Add a food name, a quantity, and a valid price for every manual quotation item.");
      }
      const names = [...Object.keys(quantities), ...normalizedNames].map((food) => food.toLocaleLowerCase());
      if (new Set(names).size !== names.length) throw new Error("Each requested or manual quotation item must have a unique food name.");
      manualLines.forEach((line, index) => {
        quantities[normalizedNames[index]!] = Number(line.quantity);
        prices[normalizedNames[index]!] = Number(line.price);
      });
      if (!Object.keys(quantities).length || Object.values(prices).some((price) => !Number.isInteger(price) || price < 0)) throw new Error("Select at least one item and enter a valid price for each item.");
      const result = await quoteEvent({ data: { eventId: event.id, quantities, prices, note: notes[event.id] ?? "" } });
      setMessage(`Quotation sent to Faculty. Estimated budget: ₹${result.estimatedBudget}.`);
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not send this quotation."); }
    finally { setBusy(false); }
  }

  async function respondToQuotation(event: EventRow, approve: boolean) {
    setError(""); setMessage(""); setBusy(true);
    try {
      const result = await reviewQuotation({ data: { eventId: event.id, approve, note: notes[event.id] ?? "" } });
      setMessage(result.status === "approved" ? "Quotation approved. The canteen can now confirm and publish the event." : "Change request sent to the canteen.");
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not update the quotation."); }
    finally { setBusy(false); }
  }

  async function publishEvent(event: EventRow) {
    setError(""); setMessage(""); setBusy(true);
    try {
      const confirmedFoodQuantities = event.food_confirmation.quantities ?? {};
      const confirmedFoodPrices = event.food_confirmation.prices ?? {};
      const result = await publish({ data: { eventId: event.id, confirmedFoodQuantities, confirmedFoodPrices, note: notes[event.id] ?? "" } });
      setMessage(result.status === "published" ? "Event published. Faculty members can now generate event tokens." : "Event publication updated.");
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not publish this event."); }
    finally { setBusy(false); }
  }

  async function markTokenCollected(token: TokenRow) {
    setError(""); setMessage(""); setBusy(true);
    try { await collectToken({ data: { tokenId: token.id } }); setMessage(`Token ${token.token_number} verified and marked served.`); await load(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Could not verify this token."); }
    finally { setBusy(false); }
  }

  async function completeEvent(event: EventRow) {
    if (!confirmInLanguage("Complete this event? No more tokens can be issued or served. Save the served quantities first.")) return;
    setError(""); setMessage(""); setBusy(true);
    try { await complete({ data: { eventId: event.id } }); setMessage("Event completed."); await load(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Could not complete this event. Please refresh and try again."); }
    finally { setBusy(false); }
  }

  async function saveServedQuantities(event: EventRow) {
    setError(""); setMessage(""); setBusy(true);
    try {
      const quantities = servedFoodSelection[event.id] ?? event.served_food_quantities ?? {};
      await saveServed({ data: { eventId: event.id, quantities } });
      setMessage("Served food quantities saved."); await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not save served quantities."); }
    finally { setBusy(false); }
  }

  async function deleteEvent(event: EventRow) {
    if (!confirmInLanguage("Delete this event? It will be removed from every dashboard, and people who hold a token will be told that it is cancelled.")) return;
    setError(""); setMessage(""); setBusy(true);
    try {
      await archiveEvent({ data: { eventId: event.id } });
      setMessage("Event deleted.");
      await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not delete this event."); }
    finally { setBusy(false); }
  }

  async function saveDetails(event: EventRow, formEvent: React.FormEvent<HTMLFormElement>) {
    formEvent.preventDefault(); setError(""); setMessage("");
    const form = new FormData(formEvent.currentTarget);
    const food = Object.fromEntries(Object.entries(editFoodSelection[event.id] ?? event.food_requirements).filter(([, quantity]) => quantity > 0));
    const ownEvent = event.organizer === "canteen";
    if (!ownEvent && !Object.keys(food).length && !String(form.get("foodRequestMessage")).trim()) return setError("Select at least one food item or enter a message to the canteen.");
    setBusy(true);
    try {
      await updateDetails({ data: { eventId: event.id, name: String(form.get("name")), description: String(form.get("description")), eventDate: String(form.get("eventDate")), venue: String(form.get("venue")), ...(ownEvent ? { capacity: Number(form.get("capacity")) } : { foodRequestMessage: String(form.get("foodRequestMessage")), foodRequirements: food }) } });
      setEditingEvent(null); setMessage("Event details updated."); await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not update event details."); }
    finally { setBusy(false); }
  }

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return (
    <section className="space-y-5" aria-label="Event token management">
      {mode === "faculty" ? (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary">ORGANIZE</p>
          <h2 className="display mt-1 text-2xl">Plan an event</h2>
          <p className="mt-1 text-sm text-muted-foreground">Send your event details and food needs to the canteen. You can review its reply and manage tokens here.</p>
        </div>
      ) : (
        <div className="rounded-3xl border border-primary/25 bg-primary/[0.04] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="display text-2xl">Faculty Event Requests</h2>
              <p className="mt-1 text-sm text-muted-foreground">Review event details and instructions, confirm food and pricing, then publish after faculty approval.</p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 font-semibold text-amber-700">
                {events.filter((event) => event.status === "requested").length} pending
              </span>
              <span className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1 font-semibold text-primary">
                {events.filter((event) => event.status === "accepted" || event.status === "changes_requested").length} quotations due
              </span>
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 font-semibold text-emerald-700">
                {events.filter((event) => event.status === "approved").length} approved to publish
              </span>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-primary/20 pt-4">
            <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">You can also hold your own event for faculty. It appears in the Faculty Dashboard as soon as you publish it.</p>
            <button type="button" aria-expanded={creating} onClick={() => setCreating((open) => !open)} className="rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground">{creating ? "Close" : "Create event"}</button>
          </div>
        </div>
      )}
      {(mode === "faculty" || creating) && <form onSubmit={createEvent} className="hz-faculty-create-form space-y-4 rounded-2xl p-4 sm:p-5">
        <h3 className="display text-xl">{mode === "canteen" ? "Create an event for faculty" : "Create an event request"}</h3>
        <p className="text-sm text-muted-foreground">{mode === "canteen" ? "Only faculty members of your canteen can see this event and get a token." : "Add the event, audience and food details. The canteen will review your request and send a quotation."}</p>
        <section className="space-y-2"><p className="text-sm font-bold uppercase tracking-wider text-primary">1 · Event details</p>
          <input required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="Event name" aria-label="Event name" className="w-full rounded-2xl border border-input bg-ink-soft px-4 py-3 text-sm" />
          <label htmlFor="faculty-event-details" className="block space-y-2 rounded-2xl border border-primary/45 bg-primary/[0.06] p-3 shadow-[0_0_24px_hsl(var(--primary)/0.06)]">
            <span className="block text-xs font-bold tracking-[0.14em] text-primary">ABOUT YOUR EVENT (OPTIONAL)</span>
            <textarea id="faculty-event-details" maxLength={1000} value={description} onChange={(event) => setDescription(event.currentTarget.value)} placeholder={mode === "canteen" ? "What is the event for?" : "What is the event for? Add any details the canteen should know."} aria-label="About your event (optional)" className="min-h-20 w-full resize-y rounded-xl border border-primary/25 bg-background/75 px-4 py-3 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" rows={2} />
          </label>
          <div className="space-y-2 rounded-2xl border border-border bg-card/70 p-3" aria-label="Event logo upload">
            <label className="block space-y-2 text-xs text-muted-foreground">
              <span className="block font-bold uppercase tracking-wider text-primary">EVENT LOGO (OPTIONAL)</span>
              <input ref={eventLogoInput} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" aria-label="Upload event logo" onChange={(event) => {
                const file = event.currentTarget.files?.[0] ?? null;
                if (file && !["image/jpeg", "image/png"].includes(file.type)) { setError("Choose a JPG or PNG image."); event.currentTarget.value = ""; return; }
                if (file && file.size > FACULTY_EVENT_LOGO_MAX_BYTES) { setError("Event logos must be 8 MB or smaller."); event.currentTarget.value = ""; return; }
                setError(""); setEventLogoFile(file);
              }} className="block min-h-11 w-full cursor-pointer rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-full file:border-0 file:bg-primary file:px-4 file:py-2 file:text-xs file:font-semibold file:text-primary-foreground" />
              <span className="block">PNG, JPG or JPEG · maximum 8 MB</span>
              <span className="block font-medium text-foreground/75">Fixed display size: 16:10 landscape · 1200 × 750 px recommended. Images are cropped to this frame.</span>
            </label>
            {eventLogoFile && <div className="flex flex-wrap items-center gap-2" aria-live="polite">
              <p className="min-w-0 flex-1 truncate text-xs text-foreground"><span className="font-semibold">Selected file:</span> {eventLogoFile.name}</p>
              <button type="button" onClick={() => { if (eventLogoInput.current) { eventLogoInput.current.value = ""; eventLogoInput.current.click(); } }} className="rounded-full border border-primary/40 px-3 py-2 text-xs font-semibold text-primary">Replace image</button>
              <button type="button" onClick={() => { setEventLogoFile(null); setEventLogoCrop(null); setError(""); if (eventLogoInput.current) eventLogoInput.current.value = ""; }} className="rounded-full border border-border px-3 py-2 text-xs font-semibold text-muted-foreground">Remove image</button>
            </div>}
            {eventLogoPreview
              ? <EventLogoCropAdjust key={eventLogoFile?.name ?? "event-logo"} src={eventLogoPreview} onCropChange={handleLogoCropChange} />
              : <div className="mx-auto grid aspect-[16/10] w-full max-w-xs place-items-center rounded-xl border border-dashed border-border bg-ink-soft px-4 text-center text-xs text-muted-foreground" aria-label="Event image preview frame">Your event image preview · 16:10</div>}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs text-muted-foreground">Event date<input required type="date" min={today} value={eventDate} onChange={(event) => setEventDate(event.currentTarget.value)} aria-label="Event date" className="mt-1 w-full rounded-xl border border-input bg-ink-soft px-3 py-3 text-sm text-foreground" /></label>
            <label className="block text-xs text-muted-foreground">Venue<input required minLength={2} maxLength={200} value={venue} onChange={(event) => setVenue(event.currentTarget.value)} placeholder="Building, hall or location" aria-label="Event venue" className="mt-1 w-full rounded-xl border border-input bg-ink-soft px-3 py-3 text-sm text-foreground" /></label>
          </div>
        </section>
        <label className="block text-sm text-muted-foreground"><span className="font-bold uppercase tracking-wider text-primary">2 · Expected participants</span>
          <input required type="number" min={1} max={9999} value={capacity} onChange={(event) => setCapacity(event.currentTarget.value)} aria-label="Expected participants" className="mt-1 w-full rounded-2xl border border-input bg-ink-soft px-4 py-3 text-sm text-foreground" />
        </label>
        <label className="block text-sm text-muted-foreground"><span className="font-bold uppercase tracking-wider text-primary">3 · Create a 7-digit event access code</span>
          <input required inputMode="numeric" pattern="[0-9]{7}" maxLength={7} value={eventCode} onChange={(event) => setEventCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 7))} aria-label="7-digit Event Code" placeholder="1234567" className="mt-1 w-full rounded-2xl border border-input bg-ink-soft px-4 py-3 font-mono tracking-[0.3em] text-foreground" />
        </label>
        <p className="-mt-2 text-xs text-muted-foreground">Share this code with attendees. They will use it to view the published event and request a token.</p>
        {mode === "faculty" && <p className="text-xs text-muted-foreground">{`This event will be sent privately to ${canteenName}. Faculty members see it after approval and publication.`}</p>}
        <div className="space-y-2">
          <p className="text-sm font-bold uppercase tracking-wider text-primary">4 · Food menu selection</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="text-sm font-semibold text-foreground">Food preparation request</h3><p className="mt-1 text-xs text-muted-foreground">Selected canteen: <strong className="font-semibold text-foreground">{canteenName}</strong></p></div>
            <button type="button" onClick={() => setMenuDialogOpen(true)} aria-label={`Choose food from ${canteenName} menu`} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-bold text-foreground transition hover:border-primary"><List className="h-4 w-4 text-primary" /> Choose food</button>
          </div>
          <FoodQuantitySummary quantities={foodSelection} title="Selected items" />
        </div>
        {mode === "faculty" && <label className="block space-y-1 text-sm text-muted-foreground"><span className="font-bold uppercase tracking-wider text-primary">5 · Message to Canteen (Optional)</span><textarea maxLength={500} value={foodRequestMessage} onChange={(event) => setFoodRequestMessage(event.currentTarget.value)} placeholder="Special instructions or notes for the canteen" aria-label="Message to Canteen (Optional)" rows={2} className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm text-foreground" /></label>}
        <button disabled={busy} className="hz-faculty-submit-request rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60">{mode === "canteen" ? busy ? "Publishing…" : "Publish event" : busy ? "Sending…" : "Send event request"}</button>
      </form>}

      {(error || loadError || message) && <p role={error || loadError ? "alert" : "status"} className={`rounded-2xl border p-3 text-sm ${error || loadError ? "border-red-500/40 bg-red-500/10 text-red-500" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-600"}`}>{error || loadError || message}</p>}
      {mode === "faculty" && menuLoading && !events.length && <p role="status" className="text-sm text-muted-foreground">Loading your event requests…</p>}
      {!events.length && mode === "faculty" && !menuLoading && <div className="hz-faculty-events-empty"><h3>Your event requests will appear here</h3><p>After you send a request, use this space to review the canteen's response, quotation and event progress.</p></div>}

      {mode === "faculty" && events.length > 0 && <div className="hz-faculty-event-list-heading"><p className="hz-customer-eyebrow">TRACK PROGRESS</p><h3 className="display">Your event requests</h3><p>Each card shows the canteen's latest response, quotation, participant tokens and next steps.</p></div>}

      {events.map((event) => {
        const eventTokens = tokens.filter((token) => token.event_id === event.id);
        const issued = eventTokens.filter((token) => token.status !== "cancelled").length;
        const collected = eventTokens.filter((token) => token.status === "collected").length;
        const cancelled = eventTokens.filter((token) => token.status === "cancelled").length;
        const quotationQuantities = event.food_confirmation.quantities ?? {};
        const quotationPrices = event.food_confirmation.prices ?? {};
        const finalExpenditure = Object.entries(event.served_food_quantities ?? {}).reduce((sum, [food, quantity]) => sum + quantity * (quotationPrices[food] ?? 0), 0);
        const eventRequests = requestsByEvent.get(event.id) ?? [];
        const ownEvent = event.organizer === "canteen";
        const editable = canEditFacultyEvent(event) && (mode === "faculty") !== ownEvent;
        const tokenQuery = (tokenSearch[event.id] ?? "").trim().toLowerCase();
        const shownTokens = tokenQuery ? eventTokens.filter((token) => token.token_number.toLowerCase().includes(tokenQuery)) : eventTokens;
        // Dishes the canteen added by hand are part of the agreement, although they are not on the menu.
        const agreedItems = [...menuItems, ...Object.entries(quotationQuantities).filter(([food]) => !menuItems.some((item) => item.name === food)).map(([food]) => ({ id: `agreed-${food}`, name: food, price: quotationPrices[food] ?? 0, image: null, category: "", stock: null }))];
        const pending = eventRequests.some((request) => request.status === "pending");
        const requestedFoodImageKey = menuItems.find((item) => (event.food_requirements[item.name] ?? 0) > 0)?.image ?? menuItems[0]?.image;
        const requestedFoodImage = requestedFoodImageKey ? foodImage(requestedFoodImageKey) : undefined;
        const eventImage = eventLogoUrls[event.id] ?? requestedFoodImage ?? decorativeFoodImage;
        return <article key={event.id} id={`event-${event.id}`} className={mode === "canteen" ? "hz-canteen-event-card rounded-3xl border border-border bg-card p-4" : "rounded-3xl border border-border bg-card p-5"}>
          {mode === "canteen" ? <div className="hz-faculty-event-overview">
            <div className="hz-faculty-event-photo"><img src={eventImage} alt={eventLogoUrls[event.id] ? `${event.name} event logo` : `${event.name} event food`} loading="lazy" /></div>
            <div className="hz-faculty-event-details">
              <div className="hz-faculty-event-topline"><div><p className="text-xs font-black tracking-[0.15em] text-primary">{formatFacultyEventSerial(event.serial_number)}</p><span className={`mt-2 inline-flex rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] ${eventStatusClass(event.status)}`}>{eventStatusLabel(event.status)}</span></div><span className="hz-faculty-event-token-badge"><Ticket className="h-4 w-4" />{issued}/{event.approved_capacity} tokens issued</span></div>
              <h3 data-no-translate className="display hz-faculty-event-name">{event.name}</h3>
              <p data-no-translate className="hz-faculty-event-canteen">{canteenName}</p>
              <p className="hz-faculty-event-code">Event Code: <span data-no-translate>{event.event_code}</span></p>
              {event.description && <p data-no-translate className="hz-faculty-event-description">{event.description}</p>}
              <div className="hz-faculty-event-meta"><span><CalendarDays aria-hidden="true" />{event.event_date ? dashboardDate(`${event.event_date}T00:00:00`, { dateStyle: "medium" }) : "Date not set"}</span><span><UsersRound aria-hidden="true" />{event.initial_capacity} Participants</span><span><MapPin aria-hidden="true" />Venue: <b data-no-translate>{event.venue || "Not set"}</b></span></div>
            </div>
          </div> : <>
            {eventLogoUrls[event.id] && <EventLogoImage src={eventLogoUrls[event.id]} alt={`${event.name} event logo`} className="mb-4" />}
            <p className="mb-2 text-xs font-black tracking-[0.2em] text-primary">{formatFacultyEventSerial(event.serial_number)}</p>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><span className={`inline-flex rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] ${eventStatusClass(event.status)}`}>{eventStatusLabel(event.status)}</span><p data-no-translate className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{canteenName}</p><h3 data-no-translate className="display mt-1 text-xl">{event.name}</h3><p className="mt-1 text-xs text-muted-foreground">Event Code: <span data-no-translate className="font-mono font-bold tracking-widest text-foreground">{event.event_code}</span></p></div>
              <span className="rounded-full border border-border px-3 py-1 text-xs font-semibold">{issued}/{event.approved_capacity} tokens issued</span>
            </div>
            {event.description && <p data-no-translate className="mt-3 text-sm text-muted-foreground">{event.description}</p>}
            <div className="mt-3 grid gap-2 rounded-2xl bg-ink-soft p-3 text-xs sm:grid-cols-3"><p><CalendarDays className="mr-1 inline h-3.5 w-3.5 text-primary" />{event.event_date ? dashboardDate(`${event.event_date}T00:00:00`, { dateStyle: "medium" }) : "Date not set"}</p><p><strong>Venue:</strong> <span data-no-translate={event.venue ? true : undefined}>{event.venue || "Not set"}</span></p><p><strong>Expected participants:</strong> {event.initial_capacity}</p></div>
          </>}
          {mode === "canteen" && event.food_request_message && <div className="mt-3 rounded-2xl border border-primary/50 bg-primary/10 p-4 shadow-[0_0_24px_hsl(var(--primary)/0.06)]"><p className="text-[10px] font-bold uppercase tracking-widest text-primary">Faculty instructions</p><p data-no-translate className="mt-1 whitespace-pre-wrap text-base font-medium text-foreground">{event.food_request_message}</p></div>}
          {mode === "canteen" && event.faculty_note && <div className="mt-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3"><p className="text-[10px] font-bold uppercase tracking-widest text-amber-700">Faculty response</p><p data-no-translate className="mt-1 whitespace-pre-wrap text-sm text-foreground">{event.faculty_note}</p></div>}
          {mode === "faculty" && event.faculty_note && <p className="mt-3 rounded-xl bg-ink-soft p-3 text-xs text-muted-foreground">Your note to canteen: <span data-no-translate>{event.faculty_note}</span></p>}
          {(mode === "faculty") !== ownEvent && <div className="mt-3 flex flex-wrap gap-2">{editable && <button type="button" onClick={() => { if (editingEvent !== event.id) setEditFoodSelection((current) => ({ ...current, [event.id]: event.food_requirements })); setEditingEvent((current) => current === event.id ? null : event.id); }} className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-muted-foreground">{editingEvent === event.id ? "Close event editor" : "Change event details"}</button>}<button type="button" disabled={busy} onClick={() => void deleteEvent(event)} className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-bold text-red-600 transition hover:bg-red-500/15 disabled:opacity-50 dark:text-red-400"><Trash2 className="h-3.5 w-3.5" />Delete Event</button></div>}
          {editable && editingEvent === event.id && <form onSubmit={(formEvent) => saveDetails(event, formEvent)} className="mt-3 space-y-2 rounded-2xl border border-border p-4">
            <input name="name" defaultValue={event.name} required minLength={2} maxLength={120} aria-label="Edit event name" className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" />
            <textarea name="description" defaultValue={event.description} maxLength={1000} aria-label="Edit event details" className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" rows={2} />
            <input name="eventDate" type="date" defaultValue={event.event_date ?? ""} required aria-label="Edit event date" className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" />
            <input name="venue" defaultValue={event.venue} required minLength={2} maxLength={200} aria-label="Edit event venue" className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" />
            {ownEvent ? <label className="block text-xs text-muted-foreground">Expected participants<input name="capacity" type="number" min={1} max={9999} required defaultValue={event.approved_capacity} aria-label="Edit expected participants" className="mt-1 w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm text-foreground" /></label> : <>
            <textarea name="foodRequestMessage" defaultValue={event.food_request_message} maxLength={500} aria-label="Edit message to canteen" placeholder="Message to Canteen (Optional)" className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" rows={2} />
            <MenuQuantityPicker items={menuItems} loading={menuLoading} quantities={editFoodSelection[event.id] ?? event.food_requirements} onChange={(value) => setEditFoodSelection((current) => ({ ...current, [event.id]: value }))} label="Requested food items" />
            </>}
            <button disabled={busy} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Save event details</button>
          </form>}
          {mode === "canteen" && <section className="hz-faculty-event-food-budget" aria-label={ownEvent ? "Event food" : "Faculty food request and estimated budget"}>
            <div className="hz-faculty-event-food-title"><Utensils aria-hidden="true" /><strong>{ownEvent ? "Event food" : "Faculty Food Request"}</strong></div>
            <ul className="hz-faculty-event-food-list">{Object.entries(event.food_requirements).filter(([, quantity]) => quantity > 0).map(([food, quantity]) => <li key={food}><span data-no-translate>{food}</span><b>× {quantity}</b></li>)}</ul>
            <div className="hz-faculty-event-budget"><Coins aria-hidden="true" /><span>Estimated Budget</span><strong>{formatINR(event.estimated_budget || 0)}</strong></div>
          </section>}
          {mode === "canteen" ? <section className="hz-faculty-event-statistics" aria-label="Event statistics">
            <h4><Layers3 aria-hidden="true" />Event Statistics</h4>
            <div className="hz-faculty-event-stat-grid">
              <EventStat icon={UsersRound} label="Expected Participants" value={event.initial_capacity} />
              <EventStat icon={Layers3} label="Approved Capacity" value={event.approved_capacity} />
              <EventStat icon={Ticket} label="Tokens Issued" value={issued} />
              <EventStat icon={Ticket} label="Tokens Remaining" value={Math.max(0, event.approved_capacity - issued)} />
              <EventStat icon={Coins} label="Tokens Collected" value={collected} />
              <EventStat icon={CircleX} label="Cancelled Tokens" value={cancelled} />
              <EventStat icon={Store} label="Canteen Allocation" value={`${issued} / ${event.approved_capacity}`} />
              <EventStat icon={Wallet} label="Final Expenditure" value={formatINR(finalExpenditure)} />
            </div>
          </section> : <>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <Metric label="Expected participants" value={event.initial_capacity} />
              <Metric label="Approved capacity" value={event.approved_capacity} />
              <Metric label="Tokens issued" value={issued} />
              <Metric label="Tokens remaining" value={Math.max(0, event.approved_capacity - issued)} />
              <Metric label="Tokens collected" value={collected} />
              <Metric label="Cancelled tokens" value={cancelled} />
              <Metric label="Canteen allocation" value={`${issued} / ${event.approved_capacity}`} />
              <Metric label="Estimated budget" value={formatINR(event.estimated_budget || 0)} />
              <Metric label="Final expenditure" value={formatINR(finalExpenditure)} />
            </div>
            <div className="mt-3"><FoodQuantitySummary quantities={event.food_requirements} title="Faculty food request" /></div>
          </>}
          {!ownEvent && Object.keys(quotationQuantities).length > 0 && <div className="mt-2"><FoodQuantitySummary quantities={quotationQuantities} prices={quotationPrices} title="Canteen quotation and confirmed food" /></div>}
          {mode === "faculty" && ["published", "closed"].includes(event.status) && Object.keys(quotationQuantities).length > 0 && <ActualFoodQuantitiesSummary requested={event.food_requirements} facultyMessage={event.food_request_message} planned={quotationQuantities} served={event.served_food_quantities ?? {}} updatedAt={event.served_food_updated_at} />}
          {event.canteen_note && <p className="mt-2 rounded-xl bg-ink-soft p-3 text-xs text-muted-foreground">Canteen response: {event.canteen_note}</p>}
          {event.status === "quotation_received" && <div className="hz-event-quotation-pending" role="status" aria-live="polite"><Clock3 aria-hidden="true" /><div><strong>{mode === "canteen" ? "AWAITING FACULTY APPROVAL" : "QUOTATION RECEIVED"}</strong><p>{mode === "canteen" ? "The quotation has been sent to the faculty and is awaiting their approval." : "The canteen's quotation is ready for your review and approval."}</p></div></div>}

          {studentTokenRequests.filter((request) => request.event_id === event.id).length > 0 && <section className="mt-4 space-y-2 rounded-2xl border border-border p-4" aria-label={`Additional token requests for ${event.name}`}>
            <h4 className="text-sm font-bold">Additional token requests</h4>
            {studentTokenRequests.filter((request) => request.event_id === event.id).map((request) => <div key={request.id} className="rounded-xl bg-ink-soft p-3">
              <p className="text-sm font-semibold">{request.requested_count} additional token{request.requested_count === 1 ? "" : "s"} · <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${eventStatusClass(request.status)}`}>{eventStatusLabel(request.status)}</span></p>
              <p className="mt-1 text-[11px] text-muted-foreground">{`Requested ${dashboardDate(request.created_at)} · account …${request.requester_user_id.slice(-6)}${request.canteen_note ? ` · Canteen: ${request.canteen_note}` : ""}`}</p>
              {mode === "canteen" && request.status === "pending" && <div className="mt-3 space-y-2">
                <input maxLength={500} placeholder="Optional note for faculty" aria-label={`Token request note for ${event.name}`} value={notes[request.id] ?? ""} onChange={(formEvent) => setNotes({ ...notes, [request.id]: formEvent.currentTarget.value })} className="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm" />
                <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => respondToStudentTokenRequest(request, true)} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Approve and issue tokens</button><button type="button" disabled={busy} onClick={() => respondToStudentTokenRequest(request, false)} className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-muted-foreground disabled:opacity-50">Reject request</button></div>
              </div>}
            </div>)}
          </section>}

          {mode === "canteen" && event.status === "published" && <section className="mt-4 space-y-3 rounded-2xl border border-border p-4 hz-faculty-event-action-panel" aria-label={`Serving progress for ${event.name}`}>
            <h4 className="text-sm font-bold">Token verification and serving progress</h4>
            <p className="text-xs text-muted-foreground">{collected} of {issued} issued tokens served · {Math.max(0, event.approved_capacity - issued)} tokens remain available.</p>
            {eventTokens.length > 5 && <input type="search" inputMode="numeric" value={tokenSearch[event.id] ?? ""} onChange={(formEvent) => setTokenSearch({ ...tokenSearch, [event.id]: formEvent.currentTarget.value })} placeholder="Find a token number" aria-label={`Find a token number for ${event.name}`} className="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm" />}
            {tokenQuery && !shownTokens.length && <p role="status" className="text-xs text-muted-foreground">No token has this number.</p>}
            <div className="max-h-52 space-y-2 overflow-y-auto">{shownTokens.map((token) => <div key={token.id} className="flex items-center justify-between gap-3 rounded-xl bg-ink-soft p-3"><div><p className="font-mono text-sm font-bold tracking-widest">{token.token_number}</p><p className="text-[10px] text-muted-foreground">{token.status === "issued" ? "NOT SERVED YET" : token.status === "collected" ? "SERVED" : "CANCELLED"}</p></div>{token.status === "issued" && <button type="button" disabled={busy} onClick={() => markTokenCollected(token)} className="rounded-full bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Verify &amp; mark served</button>}</div>)}</div>
            {Object.keys(quotationQuantities).length > 0 && <><div className="hz-event-served-panel"><h5>Actual food quantities served</h5><MenuServedEditor planned={quotationQuantities} quantities={servedFoodSelection[event.id] ?? event.served_food_quantities ?? {}} onChange={(value) => setServedFoodSelection((current) => ({ ...current, [event.id]: value }))} /></div>
            <button type="button" disabled={busy} onClick={() => saveServedQuantities(event)} className="rounded-full border border-primary/40 px-4 py-2 text-xs font-semibold text-primary disabled:opacity-50">Save served quantities</button></>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"><p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">When everyone has been served, complete the event.</p><button type="button" disabled={busy} onClick={() => void completeEvent(event)} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Complete event</button></div>
          </section>}

          {mode === "canteen" && event.status === "requested" && <div className="mt-4 space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 hz-faculty-event-action-panel">
            <h4 className="text-sm font-bold">Faculty event request</h4>
            <p className="text-xs text-muted-foreground">Accept or reject this request. Accepted events stay private until you confirm quantities and pricing and publish.</p>
            <textarea maxLength={500} placeholder="Note for faculty (optional)" aria-label={`Review note for ${event.name}`} value={notes[event.id] ?? ""} onChange={(formEvent) => setNotes({ ...notes, [event.id]: formEvent.currentTarget.value })} className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" />
            <div className="flex flex-wrap gap-2 hz-faculty-event-action-buttons"><button type="button" disabled={busy} onClick={() => reviewEvent(event, true)} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Accept event request</button><button type="button" disabled={busy} onClick={() => reviewEvent(event, false)} className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-muted-foreground disabled:opacity-50">Reject request</button></div>
          </div>}
          {mode === "canteen" && ["accepted", "changes_requested"].includes(event.status) && <div className="mt-4 space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 hz-faculty-event-action-panel">
            <h4 className="text-sm font-bold">Prepare event quotation</h4>
            {Object.keys(event.food_requirements).length > 0 ? <>
              <p className="text-xs text-muted-foreground">Select requested dishes or alternatives, confirm quantities, and enter event prices. Faculty must approve before publishing.</p>
              <MenuConfirmationEditor items={menuItems} quantities={event.food_requirements} confirmedQuantities={confirmedFoodSelection[event.id] ?? event.food_requirements} prices={quotedPrices(event)} onQuantityChange={(food, quantity) => setConfirmedFoodSelection((current) => ({ ...current, [event.id]: { ...(current[event.id] ?? event.food_requirements), [food]: quantity } }))} onPriceChange={(food, price) => setConfirmedPrices((current) => ({ ...current, [event.id]: { ...(current[event.id] ?? {}), [food]: price } }))} />
            </> : <>
              <p className="text-xs text-muted-foreground">Faculty did not select menu items. Prepare the quotation from the faculty instructions above.</p>
            </>}
            <ManualQuotationEditor items={quotedManualItems(event)} onChange={(items) => setManualQuotationItems((current) => ({ ...current, [event.id]: items }))} />
            <QuotationBudget quantities={confirmedFoodSelection[event.id] ?? event.food_requirements} prices={{ ...menuPrices, ...quotedPrices(event) }} manualItems={quotedManualItems(event)} />
            <textarea maxLength={500} placeholder="Note for Faculty (optional)" aria-label={`Quotation note for ${event.name}`} value={notes[event.id] ?? ""} onChange={(formEvent) => setNotes({ ...notes, [event.id]: formEvent.currentTarget.value })} className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" rows={2} />
            <button type="button" disabled={busy} onClick={() => sendQuotation(event)} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Send quotation to Faculty</button>
          </div>}
          {mode === "faculty" && event.status === "quotation_received" && <div className="mt-4 space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
            <h4 className="text-sm font-bold">Canteen quotation received</h4>
            <FoodQuantitySummary quantities={quotationQuantities} prices={quotationPrices} title="Proposed food and prices" />
            <p className="text-sm font-semibold">Estimated budget: ₹{event.estimated_budget}</p>
            {event.canteen_note && <p className="whitespace-pre-wrap text-xs text-muted-foreground">Canteen note: {event.canteen_note}</p>}
            <textarea maxLength={500} placeholder="Request a change (optional note)" aria-label={`Quotation response note for ${event.name}`} value={notes[event.id] ?? ""} onChange={(formEvent) => setNotes({ ...notes, [event.id]: formEvent.currentTarget.value })} className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" rows={2} />
            <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => respondToQuotation(event, false)} className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-muted-foreground disabled:opacity-50">Request changes</button><button type="button" disabled={busy} onClick={() => respondToQuotation(event, true)} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Approve quotation</button></div>
          </div>}
          {mode === "canteen" && event.status === "approved" && <div className="mt-4 space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 hz-faculty-event-action-panel">
            <h4 className="text-sm font-bold">Faculty approved the quotation</h4><p className="text-xs text-muted-foreground">Confirm preparation and publish when the event is ready for participants.</p>
            <button type="button" disabled={busy} onClick={() => publishEvent(event)} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Confirm and Publish</button>
          </div>}

          {mode === "faculty" && event.status === "published" && <form onSubmit={(formEvent) => sendCapacityRequest(formEvent, event)} className="mt-4 space-y-2 border-t border-border pt-4">
            <h4 className="text-sm font-semibold">Request additional tokens</h4>
            {pending && <p className="text-xs text-amber-600">A request is waiting for the canteen to confirm food quantities.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              <input required type="number" min={1} max={9999} placeholder="Additional tokens" aria-label={`Additional tokens for ${event.name}`} value={additional[event.id] ?? ""} onChange={(formEvent) => setAdditional({ ...additional, [event.id]: formEvent.currentTarget.value })} className="rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" />
            </div>
            <p className="text-xs text-muted-foreground">This asks the canteen to expand the overall event capacity. No new food items are selected here.</p>
            <button disabled={busy || pending} className="rounded-full border border-primary/50 px-4 py-2 text-xs font-semibold text-primary-bright disabled:opacity-50">Send capacity request</button>
            {eventRequests.map((request) => <p key={request.id} className="text-xs text-muted-foreground">+{request.additional_tokens} requested · proposed {request.proposed_capacity} · <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${eventStatusClass(request.status)}`}>{eventStatusLabel(request.status)}</span>{request.canteen_note ? ` — ${request.canteen_note}` : ""}</p>)}
          </form>}

          {mode === "canteen" && eventRequests.filter((request) => request.status === "pending").map((request) => <div key={request.id} className="mt-4 space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
            <h4 className="text-sm font-bold">Additional quantity confirmation</h4>
            <p className="text-xs text-muted-foreground">Faculty requested +{request.additional_tokens} tokens. Proposed capacity: {request.proposed_capacity}. Currently approved: {event.approved_capacity}. Tokens issued: {issued}. Remaining: {Math.max(0, event.approved_capacity - issued)}.</p>
            <FoodQuantitySummary quantities={request.revised_food_quantities} title="Faculty requested quantities" />
            <MenuConfirmationEditor items={agreedItems} quantities={request.revised_food_quantities} confirmedQuantities={confirmedFoodSelection[request.id] ?? request.revised_food_quantities} prices={{ ...Object.fromEntries(Object.entries(quotationPrices).map(([food, price]) => [food, String(price)])), ...confirmedPrices[request.id] }} onQuantityChange={(food, quantity) => setConfirmedFoodSelection((current) => ({ ...current, [request.id]: { ...(current[request.id] ?? request.revised_food_quantities), [food]: quantity } }))} onPriceChange={(food, price) => setConfirmedPrices((current) => ({ ...current, [request.id]: { ...(current[request.id] ?? {}), [food]: price } }))} />
            <input maxLength={500} placeholder="Note for faculty (optional)" aria-label={`Confirmation note for ${event.name}`} value={notes[request.id] ?? ""} onChange={(formEvent) => setNotes({ ...notes, [request.id]: formEvent.currentTarget.value })} className="w-full rounded-xl border border-input bg-ink-soft px-3 py-2 text-sm" />
            <div className="flex gap-2"><button type="button" disabled={busy} onClick={() => respond(request, true)} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Confirm preparation capacity</button><button type="button" disabled={busy} onClick={() => respond(request, false)} className="rounded-full border border-border px-4 py-2 text-xs font-semibold text-muted-foreground disabled:opacity-50">Reject request</button></div>
          </div>)}
        </article>;
      })}
      {(mode === "faculty" || creating) && menuDialogOpen && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-3 sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setMenuDialogOpen(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="faculty-canteen-menu-title" className="glass-red max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl p-4 shadow-2xl sm:p-6">
          <div className="mb-4 flex items-start justify-between gap-3"><div><h3 id="faculty-canteen-menu-title" className="display text-xl">{canteenName} Menu</h3><p className="mt-1 text-xs text-muted-foreground">Choose available items and adjust each requested quantity.</p></div><button type="button" aria-label="Close canteen menu" onClick={() => setMenuDialogOpen(false)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button></div>
          <MenuQuantityPicker items={menuItems} loading={menuLoading} quantities={foodSelection} onChange={setFoodSelection} label="Available menu items" />
          <div className="sticky bottom-0 mt-4 flex justify-end bg-card/95 pt-3"><button type="button" onClick={() => setMenuDialogOpen(false)} className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground">Done</button></div>
        </section>
      </div>}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-xl bg-ink-soft p-3"><p className="text-muted-foreground">{label}</p><p className="mt-1 font-bold text-foreground">{value}</p></div>;
}

function EventStat({ icon: Icon, label, value }: { icon: typeof UsersRound; label: string; value: string | number }) {
  return <div className="hz-faculty-event-stat"><Icon aria-hidden="true" /><span>{label}</span><strong>{value}</strong></div>;
}

function formatINR(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

function MenuQuantityPicker({ items, loading, quantities, onChange, label }: {
  items: EventMenuItem[];
  loading: boolean;
  quantities: Record<string, number>;
  onChange: (quantities: Record<string, number>) => void;
  label: string;
}) {
  const selected = Object.entries(quantities).filter(([, quantity]) => Number.isInteger(quantity) && quantity > 0);
  const update = (name: string, quantity: number) => {
    const next = { ...quantities };
    if (quantity <= 0) delete next[name];
    else next[name] = Math.min(100000, Math.floor(quantity));
    onChange(next);
  };

  if (loading) return <p role="status" className="co-loading rounded-2xl border border-border p-4 text-sm text-muted-foreground">Loading {label.toLowerCase()}…</p>;
  if (!items.length) return <p role="status" className="rounded-2xl border border-border p-4 text-sm text-muted-foreground">This canteen has no available menu items right now.</p>;

  return <div className="space-y-4" aria-label={label}>
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-ink-soft px-3 py-2.5">
      <p className="text-xs font-semibold text-foreground">Choose dishes and set the requested quantity.</p>
      <span className="rounded-full border border-primary/35 bg-primary/10 px-3 py-1 text-[11px] font-bold tabular-nums text-primary">
        {selected.length} items · {selected.reduce((sum, [, quantity]) => sum + quantity, 0)} total
      </span>
    </div>
    <div className="grid gap-3 lg:grid-cols-2">
      {items.map((item) => {
        const quantity = quantities[item.name] ?? 0;
        return <article key={item.id} className={`grid min-w-0 grid-cols-[3.75rem_minmax(0,1fr)] gap-x-3 gap-y-3 rounded-2xl border p-3 transition-colors sm:grid-cols-[4.25rem_minmax(0,1fr)_auto] sm:items-center sm:gap-3 sm:p-4 ${quantity ? "border-primary/55 bg-primary/[0.07] shadow-sm shadow-primary/5" : "border-border bg-card hover:border-primary/35"}`}>
          {item.image
            ? <img src={item.image} alt="" loading="lazy" className="h-[3.75rem] w-[3.75rem] rounded-xl border border-border/70 bg-ink-soft object-cover sm:h-[4.25rem] sm:w-[4.25rem]" />
            : <div aria-hidden="true" className="grid h-[3.75rem] w-[3.75rem] place-items-center rounded-xl border border-border bg-ink-soft text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:h-[4.25rem] sm:w-[4.25rem]">Food</div>}
          <div className="min-w-0 self-center">
            <p data-no-translate className="break-words text-sm font-bold leading-snug text-foreground">{item.name}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-ink-soft px-2 py-0.5 text-[10px] font-medium text-muted-foreground">{item.category || "Menu item"}</span>
              <span className="text-xs font-bold tabular-nums text-foreground">₹{Number(item.price).toFixed(0)}</span>
            </div>
          </div>
          <div className="col-span-2 flex min-w-0 items-center justify-between gap-3 border-t border-border/70 pt-2.5 sm:col-span-1 sm:justify-end sm:border-0 sm:pt-0">
            <span className="text-[11px] font-medium text-muted-foreground">{quantity ? "Requested quantity" : "Add quantity"}</span>
            <div className="flex shrink-0 items-center gap-2 rounded-full border border-border bg-background p-1">
              <button type="button" disabled={!quantity} aria-label={`Remove one ${item.name}`} onClick={() => update(item.name, quantity - 1)} className="grid h-9 w-9 place-items-center rounded-full border border-border text-lg font-medium text-foreground transition hover:bg-ink-soft disabled:opacity-40">−</button>
              <span aria-live="polite" aria-label={`${item.name} quantity`} className="min-w-8 text-center text-sm font-bold tabular-nums text-foreground">{quantity}</span>
              <button type="button" disabled={quantity >= 100000} aria-label={`Add one ${item.name}`} onClick={() => update(item.name, quantity + 1)} className="grid h-9 w-9 place-items-center rounded-full bg-primary text-lg font-medium text-primary-foreground transition hover:brightness-95 disabled:opacity-40">+</button>
            </div>
          </div>
        </article>;
      })}
    </div>
    <div className="rounded-2xl border border-primary/25 bg-primary/[0.035] p-2.5 sm:p-3">
      <div className="rounded-xl bg-ink-soft p-3">
        <p className="text-xs font-semibold text-foreground">Selected items</p>
        {selected.length
          ? <ul className="mt-2 flex flex-wrap gap-2">{selected.map(([name, quantity]) => <li key={name} className="rounded-full border border-primary/25 bg-card px-3 py-1 text-xs text-foreground"><span data-no-translate>{name}</span> × {quantity}</li>)}</ul>
          : <p className="mt-2 text-xs text-muted-foreground">No items selected yet.</p>}
      </div>
    </div>
  </div>;
}

function MenuConfirmationEditor({ items, quantities, confirmedQuantities, prices, onQuantityChange, onPriceChange }: {
  items: EventMenuItem[];
  quantities: Record<string, number>;
  confirmedQuantities: Record<string, number>;
  prices: Record<string, string>;
  onQuantityChange: (name: string, quantity: number) => void;
  onPriceChange: (name: string, price: string) => void;
}) {
  return <div className="space-y-2" aria-label="Confirm food quantities and prices">
    {items.map((item) => {
      const quantity = confirmedQuantities[item.name] ?? 0;
      const requested = quantities[item.name];
      return <div key={item.id} className={`grid items-center gap-2 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_120px_130px] ${quantity ? "border-primary/40 bg-primary/5" : "border-border"}`}>
        <div className="flex min-w-0 items-center gap-2">
          {item.image && <img src={item.image} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover" />}
          <div className="min-w-0"><p data-no-translate className="truncate text-sm font-semibold text-foreground">{item.name}</p><p className="text-[11px] text-muted-foreground">{requested ? `Faculty requested: ${requested}` : "Alternative menu item"}</p></div>
        </div>
        <div className="flex items-center justify-center gap-2" aria-label={`${item.name} quotation quantity`}>
          <button type="button" aria-label={`Remove one quoted ${item.name}`} disabled={!quantity} onClick={() => onQuantityChange(item.name, Math.max(0, quantity - 1))} className="grid h-8 w-8 place-items-center rounded-full border border-border text-lg disabled:opacity-40">-</button>
          <span className="w-7 text-center text-sm font-bold tabular-nums">{quantity}</span>
          <button type="button" aria-label={`Add one quoted ${item.name}`} disabled={quantity >= 100000} onClick={() => onQuantityChange(item.name, quantity + 1)} className="grid h-8 w-8 place-items-center rounded-full bg-primary text-lg text-primary-foreground">+</button>
        </div>
        {quantity > 0 && <label className="text-[11px] text-muted-foreground">Event price (INR)
          <input type="number" min={0} max={10000000} step={1} required aria-label={`Price for ${item.name}`} value={prices[item.name] ?? String(item.price)} onChange={(event) => onPriceChange(item.name, event.currentTarget.value)} className="mt-1 w-full rounded-lg border border-input bg-ink-soft px-2 py-2 text-sm text-foreground" />
        </label>}
      </div>;
    })}
    {Object.keys(quantities).filter((name) => !items.some((item) => item.name === name)).map((name) => <div key={name} className="flex items-center justify-between rounded-xl border border-red-500/30 p-3 text-xs"><span>{name} is unavailable. Remove it from the quotation.</span><button type="button" onClick={() => onQuantityChange(name, 0)} className="rounded-full border border-border px-3 py-1">Remove</button></div>)}
  </div>;
}

function ManualQuotationEditor({ items, onChange }: { items: ManualQuotationItem[]; onChange: (items: ManualQuotationItem[]) => void }) {
  const total = items.reduce((sum, item) => {
    const quantity = Number(item.quantity);
    const price = Number(item.price);
    return item.name.trim() && Number.isInteger(quantity) && quantity > 0 && Number.isInteger(price) && price >= 0 ? sum + quantity * price : sum;
  }, 0);
  return <section className="space-y-3 rounded-2xl border border-border p-3" aria-label="Manual quotation items">
    <div className="flex flex-wrap items-center justify-between gap-2"><h5 className="text-xs font-bold uppercase tracking-[0.14em] text-primary">MANUALLY ADD FOOD ITEMS</h5><button type="button" onClick={() => onChange([...items, { name: "", quantity: "1", price: "" }])} className="rounded-full border border-primary/50 bg-primary/10 px-4 py-2 text-xs font-bold text-primary transition hover:bg-primary/15">+ ADD FOOD ITEM</button></div>
    {items.map((item, index) => {
      const quantity = Number(item.quantity);
      const price = Number(item.price);
      const subtotal = item.name.trim() && Number.isInteger(quantity) && quantity > 0 && Number.isInteger(price) && price >= 0 ? quantity * price : 0;
      return <div key={index} className="grid gap-2 rounded-xl bg-ink-soft p-3 sm:grid-cols-[minmax(0,1fr)_110px_140px_auto]">
      <label className="text-[11px] text-muted-foreground">Food item name<input required maxLength={120} aria-label={`Manual food item ${index + 1}`} value={item.name} onChange={(event) => onChange(items.map((entry, row) => row === index ? { ...entry, name: event.currentTarget.value } : entry))} placeholder="e.g. Chicken Biryani" className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground" /></label>
      <label className="text-[11px] text-muted-foreground">Quantity<input required type="number" min={1} max={100000} step={1} aria-label={`Manual quantity ${index + 1}`} value={item.quantity} onChange={(event) => onChange(items.map((entry, row) => row === index ? { ...entry, quantity: event.currentTarget.value } : entry))} className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground" /></label>
      <label className="text-[11px] text-muted-foreground">Price per item (₹)<input required type="number" min={0} max={10000000} step={1} aria-label={`Manual price per item ${index + 1}`} value={item.price} onChange={(event) => onChange(items.map((entry, row) => row === index ? { ...entry, price: event.currentTarget.value } : entry))} className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground" /></label>
      <div className="flex items-center justify-between gap-3 sm:col-span-4"><p className="text-xs font-semibold text-foreground">Subtotal: ₹{subtotal.toLocaleString("en-IN")}</p><button type="button" aria-label={`Remove manual food item ${index + 1}`} onClick={() => onChange(items.filter((_, row) => row !== index))} className="rounded-full border border-border px-3 py-2 text-xs font-semibold text-muted-foreground">Remove Item</button></div>
    </div>;
    })}
    {!items.length && <p className="text-xs text-muted-foreground">Optional: add custom food items to this quotation.</p>}
    <p className="rounded-xl bg-ink-soft p-3 text-sm font-semibold">Manual items subtotal: {formatINR(total)}</p>
  </section>;
}

function MenuServedEditor({ planned, quantities, onChange }: { planned: Record<string, number>; quantities: Record<string, number>; onChange: (value: Record<string, number>) => void }) {
  return <div className="hz-event-served-editor">{Object.entries(planned).map(([name, max]) => {
    const served = quantities[name] ?? 0;
    return <label key={name} className="hz-event-served-row"><span className="hz-event-served-food"><strong data-no-translate>{name}</strong><small>Planned <b>{max}</b></small></span><span className="hz-event-served-control"><small>Served</small><input type="number" min={0} max={999999} value={served} aria-label={`Served quantity for ${name}`} onChange={(event) => onChange({ ...quantities, [name]: Math.max(0, Math.min(999999, Number(event.currentTarget.value))) })} className="w-full rounded-lg border border-input bg-ink-soft px-2 py-2 text-sm" /></span></label>;
  })}</div>;
}

function ActualFoodQuantitiesSummary({ requested, facultyMessage, planned, served, updatedAt }: { requested: Record<string, number>; facultyMessage: string; planned: Record<string, number>; served: Record<string, number>; updatedAt: string | null }) {
  return <section className="mt-3 rounded-2xl border border-primary/35 bg-primary/[0.04] p-4" aria-label="Actual food quantities served">
    <h4 className="text-xs font-bold uppercase tracking-wider text-primary">Actual Food Quantities Served</h4>
    <div className="mt-3 space-y-2">
      {Object.entries(planned).map(([name]) => {
        const actual = served[name] ?? 0;
        const originalRequest = originallyRequestedQuantity(name, requested, facultyMessage, planned[name]);
        return <div key={name} className="grid gap-1 rounded-xl bg-ink-soft p-3 text-xs sm:grid-cols-4">
          <p className="font-semibold text-foreground" data-no-translate>{name}</p>
          <p className="text-muted-foreground">Originally requested: <strong className="text-foreground">{originalRequest ?? "Not specified"}</strong></p>
          <p className="text-muted-foreground">Actual served: <strong className="text-foreground">{actual}</strong></p>
          {originalRequest !== undefined && <p className="text-muted-foreground">Remaining: <strong className="text-foreground">{Math.max(0, originalRequest - actual)}</strong></p>}
        </div>;
      })}
    </div>
    <p className="mt-2 text-[10px] text-muted-foreground">Last updated: {updatedAt ? dashboardDate(updatedAt) : "Not updated yet"}</p>
  </section>;
}

function QuotationBudget({ quantities, prices, manualItems = [] }: { quantities: Record<string, number>; prices: Record<string, number | string>; manualItems?: ManualQuotationItem[] }) {
  const menuTotal = Object.entries(quantities).reduce((sum, [name, quantity]) => sum + (quantity > 0 ? quantity * Number(prices[name] ?? 0) : 0), 0);
  const manualTotal = manualItems.reduce((sum, item) => {
    const quantity = Number(item.quantity);
    const price = Number(item.price);
    return item.name.trim() && Number.isInteger(quantity) && quantity > 0 && Number.isInteger(price) && price >= 0 ? sum + quantity * price : sum;
  }, 0);
  const total = menuTotal + manualTotal;
  return <p className="rounded-xl bg-ink-soft p-3 text-sm font-semibold">Estimated quotation total: {formatINR(total)}</p>;
}

export function eventStatusLabel(status: string) {
  const labels: Record<string, string> = { requested: "PENDING", pending: "PENDING", accepted: "ACCEPTED", quotation_received: "QUOTATION RECEIVED", changes_requested: "CHANGES REQUESTED", approved: "APPROVED", published: "ACCEPTED & PUBLISHED", rejected: "REJECTED", cancelled: "CANCELLED", closed: "COMPLETED", completed: "COMPLETED" };
  return labels[status] ?? status.toUpperCase().replaceAll("_", " ");
}

export function eventStatusClass(status: string) {
  if (status === "requested" || status === "pending") return "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300";
  if (status === "accepted" || status === "approved" || status === "published") return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  if (status === "rejected" || status === "cancelled") return "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300";
  if (status === "completed" || status === "closed") return "border-border bg-ink-soft text-muted-foreground";
  if (status === "changes_requested") return "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300";
  if (status === "quotation_received") return "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300";
  return "border-border bg-ink-soft text-foreground";
}

function FoodQuantitySummary({ quantities, prices, title }: { quantities: Record<string, number>; prices?: Record<string, number>; title: string }) {
  const entries = Object.entries(quantities).filter(([, quantity]) => quantity > 0);
  const total = entries.reduce((sum, [, quantity]) => sum + quantity, 0);
  return <div className="rounded-xl bg-ink-soft p-3">
    <div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-foreground">{title}</p><p className="text-[11px] text-muted-foreground">{entries.length} items · {total} total</p></div>
    {entries.length ? <ul className="mt-2 flex flex-wrap gap-2">{entries.map(([name, quantity]) => <li key={name} className="rounded-full border border-border px-3 py-1 text-xs text-foreground"><span data-no-translate>{name}</span> × {quantity}{prices?.[name] !== undefined ? ` · ₹${prices[name]}` : ""}</li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">No items selected yet.</p>}
  </div>;
}
