import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { WEEKDAYS, type WeeklyHours } from "@/lib/canteen-availability";
import { eachCounter, openCounters } from "@/lib/counter-parts";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  accessCodeSchema,
  applicationSchema,
  canAcceptOrders,
  generateCanteenCode,
  isCustomerRole,
  visibilities,
  MAINTENANCE_MESSAGE,
} from "@/lib/access";
import { couponCodeSchema } from "@/lib/coupons";
import { canteenLocationSchema } from "@/lib/geo";
import type { CanteenApplicationStatus } from "@/lib/canteen-owner-flow";
import { canAccessOwnerCanteen } from "@/lib/canteen-owner-flow";
import { canCreateFacultyEvent, canEditFacultyEvent, canViewPublishedEventsInCanteen, isPublishedEventViewerRole } from "@/lib/faculty-event-access";
import { EVENT_CATEGORY_IDS, todayInIndia } from "@/lib/faculty-event-flow";
import type { Database } from "@/integrations/supabase/types";
import { generateOwnerCredentialPair, hashOwnerLoginCode, ownerLoginRateLimitKey, verifyOwnerCredentialPair } from "@/lib/owner-credentials";
import {
  ORDER_TYPES,
  PAYMENT_METHODS,
  canOwnerMove,
  completionProblem,
  canOpenRefund,
  friendlyOrderError,
  isPaymentAllowed,
  mergeLines,
  isPaymentLocked,
  newPickupCode,
  REFUND_REASON_MIN, REFUND_REASON_NEEDED, type Recovery,
} from "@/lib/order-rules";

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

function canteenDashboardInstallUrl() {
  return "https://www.hungryz.in/install/canteen";
}

const CANTEEN_APPLICATION_BUCKET = "canteen-registration-documents";
const canteenPhotoTypes = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
} as const;
const canteenPhotoTypeSchema = z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const canteenPhotoPathSchema = z.string().regex(/^applications\/[0-9a-f-]{36}\/canteen-photo\.(?:jpg|png|webp|avif)$/i);

export const createCanteenApplicationPhotoUploadUrl = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ contentType: canteenPhotoTypeSchema }).parse(input))
  .handler(async ({ data }) => {
    const request = getRequest();
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const ip = forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
    const [ipKey, flowKey] = await Promise.all([
      ownerLoginRateLimitKey(`ip:canteen-application-photo:${ip}`),
      ownerLoginRateLimitKey(`owner:canteen-application-photo:${ip}`),
    ]);
    const db = await admin();
    const { data: allowed, error } = await db.rpc("hungry_allow_canteen_owner_login", { p_ip_key: ipKey, p_owner_key: flowKey });
    if (error || !allowed) throw new Error("Too many photo upload attempts. Please wait 15 minutes and try again.");
    const path = `applications/${crypto.randomUUID()}/canteen-photo.${canteenPhotoTypes[data.contentType]}`;
    const { data: signed, error: uploadError } = await db.storage.from(CANTEEN_APPLICATION_BUCKET).createSignedUploadUrl(path);
    if (uploadError || !signed) throw new Error("Secure photo upload is unavailable. Please try again soon.");
    return { path: signed.path, token: signed.token };
  });

async function removeCanteenApplicationPhoto(path?: string | null) {
  if (!path) return;
  const db = await admin();
  await db.storage.from(CANTEEN_APPLICATION_BUCKET).remove([path]);
}

async function verifyCanteenApplicationPhoto(path: string) {
  const db = await admin();
  const { data, error } = await db.storage.from(CANTEEN_APPLICATION_BUCKET).download(path);
  if (error || !data || data.size === 0 || data.size > 8 * 1024 * 1024 || !(data.type in canteenPhotoTypes)) {
    await removeCanteenApplicationPhoto(path);
    throw new Error("The canteen photo could not be verified. Choose a JPG, PNG, WebP, or AVIF image under 8 MB.");
  }
  const bytes = new Uint8Array(await data.slice(0, 12).arrayBuffer());
  const signature = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const valid = data.type === "image/jpeg" ? signature.startsWith("ffd8ff")
    : data.type === "image/png" ? signature.startsWith("89504e470d0a1a0a")
      : data.type === "image/webp" ? String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
        : data.type === "image/avif" ? String.fromCharCode(...bytes.slice(4, 8)) === "ftyp" && ["avif", "avis"].includes(String.fromCharCode(...bytes.slice(8, 12)))
          : false;
  if (!valid) {
    await removeCanteenApplicationPhoto(path);
    throw new Error("The canteen photo file is invalid. Choose a valid image and try again.");
  }
}

export const submitCanteenApplication = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({
    application: applicationSchema,
    location: canteenLocationSchema,
    photoPath: canteenPhotoPathSchema.nullable().optional(),
  }).parse(input))
  .handler(async ({ data }) => {
    const db = await admin();
    if (data.photoPath) await verifyCanteenApplicationPhoto(data.photoPath);
    const { count } = await db
      .from("canteen_applications")
      .select("id", { count: "exact", head: true })
      .eq("contact_email", data.application.contactEmail.toLowerCase())
      .eq("status", "pending");
    if ((count ?? 0) >= 3) {
      await removeCanteenApplicationPhoto(data.photoPath);
      throw new Error("You already have applications under review for this email.");
    }
    const { data: application, error } = await db.from("canteen_applications").insert({
      owner_name: data.application.ownerName,
      owner_phone: data.application.ownerPhone,
      canteen_name: data.application.canteenName,
      university_name: data.application.universityName,
      campus_location: data.application.campusLocation,
      address: data.location.address,
      latitude: data.location.latitude,
      longitude: data.location.longitude,
      contact_email: data.application.contactEmail.toLowerCase(),
      photo_path: data.photoPath ?? null,
      notes: data.application.notes || null,
    }).select("id").single();
    if (error) {
      await removeCanteenApplicationPhoto(data.photoPath);
      throw new Error("Could not submit your application. Please try again.");
    }
    try {
      const { registrationConfirmationEmail } = await import("@/lib/email-templates");
      const { sendEmailOnce } = await import("@/lib/mailer.server");
      const email = await sendEmailOnce(
        "registration_confirmation",
        data.application.contactEmail,
        registrationConfirmationEmail({ name: data.application.ownerName, registrationType: "canteen_owner" }),
        `canteen-registration:${application.id}`,
      );
      return { ok: true, emailSent: email.sent };
    } catch (emailError) {
      console.error("[registration] could not confirm canteen application email", emailError instanceof Error ? emailError.message : emailError);
      return { ok: true, emailSent: false };
    }
  });

const eventTokenPrefix = (name: string) => name.match(/[A-Za-z]/)?.[0]?.toUpperCase() ?? "E";
/** Today's menu price of each dish. Refuses a dish that is not on the menu, or whose name is there twice. */
async function eventMenuPrices(db: Awaited<ReturnType<typeof admin>>, canteenId: string, names: string[]) {
  if (!names.length) return {};
  const { data: menuItems, error } = await db.from("menu_items").select("name,price").eq("canteen_id", canteenId).eq("available", true);
  if (error) throw new Error("Could not verify the requested event menu.");
  return Object.fromEntries(names.map((name) => {
    const found = menuItems.filter((item) => item.name === name);
    if (found.length !== 1) throw new Error("Choose food item names that match one available item in your joined canteen menu.");
    return [name, found[0]!.price];
  }));
}

const eventCategorySchema = z.enum(EVENT_CATEGORY_IDS);
const eventTimeSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$/).nullable().default(null);
const eventBudgetSchema = z.number().int().min(1).max(100000000).nullable().default(null);
/** What the database refused, in words. */
const eventProblem = (message: string, words: Record<string, string>, otherwise: string) => words[message.match(/EVENT:([a-z_]+)/)?.[1] ?? ""] ?? otherwise;
/** A mail problem never undoes what was done. */
async function mailAboutEvent(eventId: string, what: import("@/lib/event-mail.server").EventMail) {
  try {
    const { sendEventMail } = await import("@/lib/event-mail.server");
    await sendEventMail(eventId, what);
  } catch (error) {
    console.error("[events] could not send email", error instanceof Error ? error.message : error);
  }
}
const eventFoodQuantities = z.record(z.string().trim().min(1).max(120), z.number().int().min(0).max(100000));
export const createFacultyEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    category: eventCategorySchema.default("other"),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000).default(""),
    eventDate: z.string().date(),
    eventTime: eventTimeSchema,
    facultyBudget: eventBudgetSchema,
    venue: z.string().trim().min(2).max(200),
    foodRequestMessage: z.string().trim().max(500).default(""),
    customFoodRequest: z.string().trim().max(500).default(""),
    initialCapacity: z.number().int().min(1).max(9999),
    foodRequirements: z.record(z.string().trim().min(1).max(120), z.number().int().min(1).max(100000)).default({}),
  }).refine((data) => Object.keys(data.foodRequirements).length > 0 || !!data.foodRequestMessage || !!data.customFoodRequest, {
    message: "Select at least one food item or enter a message to the canteen.",
    path: ["foodRequirements"],
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: profile, error: profileError } = await db.from("profiles").select("role,current_canteen_id").eq("id", context.userId).maybeSingle();
    if (!profileError && profile && !canCreateFacultyEvent(profile.role)) throw new Error("Only faculty members can create an event.");
    if (profileError || !profile?.current_canteen_id) throw new Error("Join your participating canteen before creating an event.");
    const { data: canteen } = await db.from("canteens").select("id,is_active").eq("id", profile.current_canteen_id).maybeSingle();
    if (!canteen?.is_active) throw new Error("Your participating canteen is unavailable.");
    if (data.eventDate < todayInIndia()) throw new Error("Choose today or a later date.");
    await eventMenuPrices(db, profile.current_canteen_id, Object.keys(data.foodRequirements));
    const { data: row, error } = await db.from("faculty_events").insert({
      faculty_user_id: context.userId,
      canteen_id: profile.current_canteen_id,
      name: data.name,
      description: data.description,
      category: data.category,
      event_date: data.eventDate,
      event_time: data.eventTime,
      faculty_budget: data.facultyBudget,
      venue: data.venue,
      food_request_message: data.foodRequestMessage,
      custom_food_request: data.customFoodRequest,
      food_requirements: data.foodRequirements,
      token_prefix: eventTokenPrefix(data.name),
      initial_capacity: data.initialCapacity,
      approved_capacity: data.initialCapacity,
      status: "requested",
    }).select("id,event_code,serial_number").single();
    if (error?.message.includes("faculty_not_approved")) throw new Error("HUNGRY Z must approve your faculty account before you can send a request.");
    if (error || !row) throw new Error("Could not create the event. Please try again.");
    await mailAboutEvent(row.id, "request");
    return row;
  });

export type FacultyApproval = "none" | "waiting" | "approved" | "rejected";
/** Anyone can choose "Faculty" when they register, so an admin confirms the person once. */
export const getFacultyApproval = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<FacultyApproval> => {
    const { data, error } = await ((await admin()) as unknown as SupabaseClient).from("faculty_approvals").select("status").eq("user_id", context.userId).maybeSingle();
    if (error) throw new Error("Your approval could not be checked.");
    return (data?.status as FacultyApproval | undefined) ?? "none";
  });
export const askFacultyApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<FacultyApproval> => {
    const { data, error } = await ((await admin()) as unknown as SupabaseClient).rpc("hungry_ask_faculty_approval", { p_user: context.userId });
    if (error) throw new Error(error.message.includes("not_faculty") ? "Only faculty members can create an event." : "Could not send your request. Please try again.");
    return data as FacultyApproval;
  });

/** An event the canteen holds for faculty. There is no request to answer, so it is published at once. */
export const createCanteenEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    canteenId: z.string().uuid(),
    category: eventCategorySchema.default("other"),
    eventTime: eventTimeSchema,
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000).default(""),
    eventDate: z.string().date(),
    venue: z.string().trim().min(2).max(200),
    capacity: z.number().int().min(1).max(9999),
    food: z.record(z.string().trim().min(1).max(120), z.number().int().min(1).max(100000)).default({}),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: canteen } = await db.from("canteens").select("id").eq("id", data.canteenId).eq("owner_user_id", context.userId).eq("is_active", true).maybeSingle();
    if (!canteen) throw new Error("Only the canteen owner can create this event.");
    if (data.eventDate < todayInIndia()) throw new Error("Choose today or a later date.");
    const prices = await eventMenuPrices(db, canteen.id, Object.keys(data.food));
    const { data: row, error } = await db.from("faculty_events").insert({
      faculty_user_id: context.userId,
      organizer: "canteen",
      canteen_id: canteen.id,
      name: data.name,
      description: data.description,
      category: data.category,
      event_date: data.eventDate,
      event_time: data.eventTime,
      venue: data.venue,
      food_requirements: data.food,
      food_confirmation: { quantities: data.food, prices },
      estimated_budget: Object.entries(data.food).reduce((sum, [name, quantity]) => sum + quantity * prices[name]!, 0),
      token_prefix: eventTokenPrefix(data.name),
      initial_capacity: data.capacity,
      approved_capacity: data.capacity,
      status: "published",
    }).select("id,event_code,serial_number").single();
    if (error || !row) throw new Error("Could not create the event. Please try again.");
    return row;
  });

export const completeFacultyEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    eventId: z.string().uuid(),
    /** What was really served. Kept with the event, and used for its final expenditure. */
    quantities: z.record(z.string().trim().min(1).max(120), z.number().int().min(0).max(999999)).optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    if (data.quantities && Object.keys(data.quantities).length) {
      const { error: servedError } = await db.rpc("hungry_update_faculty_event_served_quantities", { p_event_id: data.eventId, p_canteen_owner_id: context.userId, p_quantities: data.quantities });
      if (servedError) throw new Error("Could not save served quantities.");
    }
    const { error } = await db.rpc("hungry_complete_faculty_event", { p_event_id: data.eventId, p_canteen_owner_id: context.userId });
    if (error) throw new Error("Could not complete this event. Please refresh and try again.");
    await mailAboutEvent(data.eventId, "completed");
    return { ok: true };
  });

export const updateFacultyEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    eventId: z.string().uuid(),
    category: eventCategorySchema.optional(),
    eventTime: eventTimeSchema.optional(),
    facultyBudget: eventBudgetSchema.optional(),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000),
    eventDate: z.string().date(),
    venue: z.string().trim().min(2).max(200),
    foodRequestMessage: z.string().trim().max(500).default(""),
    customFoodRequest: z.string().trim().max(500).optional(),
    foodRequirements: eventFoodQuantities.default({}),
    capacity: z.number().int().min(1).max(9999).optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: event, error: readError } = await db.from("faculty_events").select("id,faculty_user_id,organizer,status,event_date,canteen_id,food_requirements").eq("id", data.eventId).is("archived_at", null).maybeSingle();
    if (readError || event?.faculty_user_id !== context.userId) throw new Error("You cannot change this event.");
    if (!canEditFacultyEvent(event)) throw new Error("This event can no longer be changed. Ask the canteen for help.");
    if (data.eventDate !== event.event_date && data.eventDate < todayInIndia()) throw new Error("Choose today or a later date.");
    const details = { name: data.name, description: data.description, event_date: data.eventDate, venue: data.venue, ...(data.category ? { category: data.category } : {}), ...(data.eventTime !== undefined ? { event_time: data.eventTime } : {}), updated_at: new Date().toISOString() };
    let update: Database["public"]["Tables"]["faculty_events"]["Update"] = details;
    if (event.organizer === "canteen") {
      if (data.capacity) {
        const { count, error: countError } = await db.from("faculty_event_tokens").select("id", { count: "exact", head: true }).eq("event_id", event.id).neq("status", "cancelled");
        if (countError) throw new Error("Could not update the event.");
        if ((count ?? 0) > data.capacity) throw new Error(`${count} tokens are already issued. Choose at least that many places.`);
        update = { ...details, initial_capacity: data.capacity, approved_capacity: data.capacity };
      }
    } else {
      const foodRequirements = Object.fromEntries(Object.entries(data.foodRequirements).filter(([, quantity]) => quantity > 0));
      const added = Object.keys(foodRequirements).filter((name) => !Object.hasOwn(event.food_requirements as object, name));
      if (!Object.keys(foodRequirements).length && !data.foodRequestMessage && !data.customFoodRequest) throw new Error("Select at least one food item or enter a message to the canteen.");
      if (added.length) await eventMenuPrices(db, event.canteen_id, added);
      update = {
        ...details, food_request_message: data.foodRequestMessage, food_requirements: foodRequirements,
        ...(data.customFoodRequest !== undefined ? { custom_food_request: data.customFoodRequest } : {}),
        ...(data.facultyBudget !== undefined ? { faculty_budget: data.facultyBudget } : {}),
        // Nothing is confirmed yet, so the number of people is still open.
        ...(data.capacity ? { initial_capacity: data.capacity, approved_capacity: data.capacity } : {}),
      };
    }
    const { data: saved, error } = await db.from("faculty_events").update(update).eq("id", data.eventId).eq("status", event.status).select("id").maybeSingle();
    if (error || !saved) throw new Error("Could not update the event.");
    return { ok: true };
  });

export const deleteFacultyEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: event, error: readError } = await db.from("faculty_events").select("id,faculty_user_id,organizer,status,archived_at").eq("id", data.eventId).maybeSingle();
    if (readError || event?.faculty_user_id !== context.userId) throw new Error("You cannot delete this event.");
    if (event.archived_at) return { deleted: true };
    const archivedAt = new Date().toISOString();
    const { data: archived, error } = await db.from("faculty_events").update({ archived_at: archivedAt, status: "closed", updated_at: archivedAt }).eq("id", data.eventId).eq("faculty_user_id", context.userId).is("archived_at", null).select("id").maybeSingle();
    if (error || !archived) throw new Error("Could not delete this event. Please refresh and try again.");
    if (event.organizer === "faculty" && !["closed", "rejected"].includes(event.status)) await mailAboutEvent(data.eventId, "cancelled");
    return { deleted: true };
  });

export const updateFacultyEventLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), imagePath: z.string().min(1).max(300).nullable() }).parse(input))
  .handler(async ({ data, context }) => {
    const prefix = `${context.userId}/${data.eventId}/`;
    if (data.imagePath !== null && (!data.imagePath.startsWith(prefix) || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|avif)$/.test(data.imagePath))) {
      throw new Error("Invalid faculty event logo path.");
    }
    const db = await admin();
    const { data: event, error: readError } = await db.from("faculty_events").select("id,faculty_user_id,event_logo_path,archived_at").eq("id", data.eventId).maybeSingle();
    if (readError || event?.faculty_user_id !== context.userId || event.archived_at) throw new Error("You cannot change this event logo.");
    const { error } = await db.from("faculty_events").update({ event_logo_path: data.imagePath, updated_at: new Date().toISOString() }).eq("id", data.eventId);
    if (error) throw new Error("Could not save the faculty event logo.");
    return { oldPath: event.event_logo_path as string | null };
  });

export const requestFacultyEventCapacity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    eventId: z.string().uuid(),
    additionalTokens: z.number().int().min(1).max(9999),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: event, error } = await db.from("faculty_events").select("id,faculty_user_id,approved_capacity,status,food_confirmation").eq("id", data.eventId).is("archived_at", null).maybeSingle();
    if (error || event?.faculty_user_id !== context.userId || event.status !== "published") throw new Error("Additional capacity can be requested after the event is published.");
    const { data: pending } = await db.from("faculty_event_capacity_requests").select("id").eq("event_id", data.eventId).eq("status", "pending").maybeSingle();
    if (pending) throw new Error("A capacity request is already awaiting the canteen.");
    const proposedCapacity = event.approved_capacity + data.additionalTokens;
    if (proposedCapacity > 9999) throw new Error("Event capacity cannot exceed 9,999 participants because event tokens use four digits.");
    const { data: request, error: insertError } = await db.from("faculty_event_capacity_requests").insert({
      event_id: data.eventId,
      faculty_user_id: context.userId,
      additional_tokens: data.additionalTokens,
      proposed_capacity: proposedCapacity,
      // What the canteen agreed to cook, including dishes it added by hand.
      revised_food_quantities: (event.food_confirmation as { quantities?: Record<string, number> } | null)?.quantities ?? {},
    }).select("id").single();
    if (insertError || !request) throw new Error(insertError?.message.includes("faculty_event_one_pending_capacity_request") ? "A capacity request is already awaiting the canteen." : "Could not send the capacity request.");
    return { ok: true, requestId: request.id, proposedCapacity };
  });

export const reviewFacultyEventRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), accept: z.boolean(), note: z.string().trim().max(500).default("") }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: result, error } = await db.rpc("hungry_review_faculty_event_request", {
      p_event_id: data.eventId,
      p_canteen_owner_id: context.userId,
      p_accept: data.accept,
      p_note: data.note,
    });
    if (error) throw new Error(error.message.includes("EVENT:not_canteen_owner") ? "You cannot review this event." : "This event request was already handled.");
    if (result === "rejected") await mailAboutEvent(data.eventId, "declined");
    return { status: result };
  });

export const submitFacultyEventQuotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    eventId: z.string().uuid(),
    quantities: z.record(z.string().trim().min(1).max(120), z.number().int().min(1).max(100000)),
    prices: z.record(z.string().trim().min(1).max(120), z.number().int().min(0).max(10000000)),
    note: z.string().trim().max(500).default(""),
  }).refine((value) => Object.keys(value.quantities).length > 0 && Object.keys(value.quantities).length === Object.keys(value.prices).length && Object.keys(value.quantities).every((name) => Object.hasOwn(value.prices, name)), "Add matching quantities and prices for the quotation.").parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: budget, error } = await db.rpc("hungry_submit_faculty_event_quotation", {
      p_event_id: data.eventId,
      p_canteen_owner_id: context.userId,
      p_quantities: data.quantities,
      p_prices: data.prices,
      p_note: data.note,
    });
    if (error) throw new Error(eventProblem(error.message, {
      quotation_not_allowed: "This quotation was already sent or the event has changed.", not_canteen_owner: "You cannot review this event.",
      invalid_quotation: "Check the name, quantity and price of every dish.", quotation_too_large: "The total of this quotation is too high.",
    }, "Could not send this quotation."));
    await mailAboutEvent(data.eventId, "quotation");
    return { estimatedBudget: budget as number };
  });

export const reviewFacultyEventQuotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), approve: z.boolean(), note: z.string().trim().max(500).default("") }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: status, error } = await db.rpc("hungry_review_faculty_event_quotation", {
      p_event_id: data.eventId,
      p_faculty_user_id: context.userId,
      p_approve: data.approve,
      p_note: data.note,
    });
    if (error) throw new Error(eventProblem(error.message, {
      quotation_not_pending: "This quotation was already answered.", not_faculty_owner: "Only the faculty member who created this event can answer.",
    }, "Could not update the quotation."));
    await mailAboutEvent(data.eventId, data.approve ? "confirmed" : "changes");
    return { status: status as string };
  });

/** The published events of a canteen, for its students, faculty and guests. Never their codes, quotations or budgets. */
export const listPublishedFacultyEventCards = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ canteenId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: profile, error: profileError } = await db.from("profiles").select("role,current_canteen_id").eq("id", context.userId).maybeSingle();
    if (profileError || !profile || !canViewPublishedEventsInCanteen(profile.role, profile.current_canteen_id, data.canteenId)) {
      throw new Error("Events are for members of this canteen.");
    }
    const { data: rows, error } = await db.from("faculty_events").select("id,serial_number,name,description,category,event_date,event_time,venue,approved_capacity,event_logo_path")
      .eq("canteen_id", data.canteenId).eq("status", "published").is("archived_at", null)
      .order("event_date").order("created_at");
    if (error) throw new Error("Could not load published events. Please try again.");
    return Promise.all((rows ?? []).map(async (row) => {
      let eventLogoUrl: string | null = null;
      if (row.event_logo_path) {
        const { data: signedLogo } = await db.storage.from("faculty-event-logos").createSignedUrl(row.event_logo_path, 60 * 60);
        eventLogoUrl = signedLogo?.signedUrl ?? null;
      }
      return {
        id: row.id,
        serial_number: row.serial_number,
        name: row.name,
        description: row.description,
        category: row.category,
        event_date: row.event_date,
        event_time: row.event_time,
        venue: row.venue,
        participants: row.approved_capacity,
        event_logo_url: eventLogoUrl,
      };
    }));
  });

/** Five wrong codes pause this person for 15 minutes. The database counts them and tells the admins. */
async function checkEventCode(userId: string, eventId: string, code: string) {
  const { data: answer, error } = await ((await admin()) as unknown as SupabaseClient).rpc("hungry_check_event_code", { p_user: userId, p_event: eventId, p_code: code });
  if (error) { console.error("[events] code not checked:", error.message); throw new Error("Could not check this code. Please try again."); }
  if (answer === "locked") throw new Error("Too many wrong codes. Wait 15 minutes, then ask the organiser for the right code.");
  if (answer !== "ok") throw new Error("Invalid Event Access Code. Check the 7-digit code and try again.");
}

/** Checks the event code before returning any event details or participant tokens. */
export const verifyFacultyEventAccessCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), eventCode: z.string().regex(/^[0-9]{7}$/) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: profile, error: profileError } = await db.from("profiles").select("role,current_canteen_id").eq("id", context.userId).maybeSingle();
    if (profileError || !profile || !isPublishedEventViewerRole(profile.role) || !profile.current_canteen_id) {
      throw new Error("Events are for members of this canteen.");
    }

    await checkEventCode(context.userId, data.eventId, data.eventCode);

    const { data: event, error: eventError } = await db.from("faculty_events")
      .select("id,canteen_id,faculty_user_id,name,serial_number,description,category,event_date,event_time,venue,approved_capacity,event_logo_path")
      .eq("id", data.eventId).eq("event_code", data.eventCode).eq("canteen_id", profile.current_canteen_id)
      .eq("status", "published").is("archived_at", null).maybeSingle();
    if (eventError || !event) throw new Error("Invalid Event Access Code. Check the 7-digit code and try again.");

    const [tokensResult, tokenCountResult, requestsResult] = await Promise.all([
      db.from("faculty_event_tokens").select("id,token_number,status")
        .eq("event_id", event.id).eq("customer_id", context.userId).eq("distributed", false).neq("status", "cancelled").order("sequence_number"),
      db.from("faculty_event_tokens").select("id", { count: "exact", head: true })
        .eq("event_id", event.id).neq("status", "cancelled"),
      db.from("faculty_event_token_requests").select("requested_count").eq("event_id", event.id).eq("status", "pending"),
    ]);
    if (tokensResult.error || tokenCountResult.error || requestsResult.error) throw new Error("Could not load event access details. Please try again.");
    const issuedTokens = tokenCountResult.count ?? 0;
    const reservedTokens = (requestsResult.data ?? []).reduce((sum, request) => sum + request.requested_count, 0);
    const tokensRemaining = Math.max(0, event.approved_capacity - issuedTokens - reservedTokens);
    const isEventCreator = event.faculty_user_id === context.userId;
    let eventLogoUrl: string | null = null;
    if (event.event_logo_path) {
      const { data: signedLogo, error: logoError } = await db.storage.from("faculty-event-logos").createSignedUrl(event.event_logo_path, 60 * 60);
      if (logoError) throw new Error("Could not load the event logo. Please try again.");
      eventLogoUrl = signedLogo.signedUrl;
    }

    return {
      id: event.id,
      name: event.name,
      serial_number: event.serial_number,
      description: event.description,
      category: event.category,
      event_date: event.event_date,
      event_time: event.event_time,
      venue: event.venue,
      approved_capacity: event.approved_capacity,
      issued_tokens: issuedTokens,
      tokens_remaining: isEventCreator ? tokensRemaining : null,
      is_event_creator: isEventCreator,
      capacity_available: isEventCreator ? tokensRemaining > 0 : true,
      my_tokens: tokensResult.data ?? [],
      event_logo_url: eventLogoUrl,
    };
  });

/** A token UUID is an unguessable bearer reference for the public scan page. */
export const getPublicFacultyEventTokenDetails = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ tokenId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const db = await admin();
    const { data: token, error: tokenError } = await db.from("faculty_event_tokens")
      .select("id,event_id,token_number,status,canteen_id")
      .eq("id", data.tokenId).maybeSingle();
    if (tokenError || !token) throw new Error("This event token could not be found.");
    const [{ data: event, error: eventError }, { data: canteen, error: canteenError }] = await Promise.all([
      db.from("faculty_events").select("id,name,serial_number,description,category,event_date,event_time,venue,status,event_logo_path")
        .eq("id", token.event_id).maybeSingle(),
      db.from("canteens").select("name").eq("id", token.canteen_id).maybeSingle(),
    ]);
    if (eventError || canteenError || !event || !canteen) throw new Error("Event details are unavailable.");
    let eventLogoUrl: string | null = null;
    if (event.event_logo_path) {
      const { data: signedLogo } = await db.storage.from("faculty-event-logos").createSignedUrl(event.event_logo_path, 60 * 60);
      eventLogoUrl = signedLogo?.signedUrl ?? null;
    }
    return {
      token_id: token.id,
      token_number: token.token_number,
      token_status: token.status,
      event_name: event.name,
      event_serial_number: event.serial_number,
      event_description: event.description,
      event_category: event.category,
      event_open: event.status === "published",
      event_date: event.event_date,
      event_time: event.event_time,
      venue: event.venue,
      canteen_name: canteen.name,
      event_logo_url: eventLogoUrl,
    };
  });

export const issueFacultyEventToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), eventCode: z.string().regex(/^[0-9]{7}$/) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: profile, error: profileError } = await db.from("profiles").select("role,current_canteen_id").eq("id", context.userId).maybeSingle();
    if (profileError || !profile?.current_canteen_id || !isPublishedEventViewerRole(profile.role)) throw new Error("Events are for members of this canteen.");
    await checkEventCode(context.userId, data.eventId, data.eventCode);
    const { data: tokens, error } = await db.rpc("hungry_issue_faculty_event_token", {
      p_event_id: data.eventId,
      p_event_code: data.eventCode,
      p_customer_user_id: context.userId,
      p_canteen_id: profile.current_canteen_id,
    });
    if (error) {
      if (error.message.includes("EVENT:full")) throw new Error("EVENT FULL");
      if (error.message.includes("EVENT:invalid_or_closed")) throw new Error("This event is no longer available. Refresh and select it again.");
      if (error.message.includes("EVENT:not_participant")) throw new Error("Join the participating canteen to get this event token.");
      throw new Error("Could not generate the event token. Please try again.");
    }
    const token = (tokens as { token_number: string; approved_capacity: number; issued_tokens: number; tokens_remaining: number; already_issued: boolean }[] | null)?.[0];
    if (!token) throw new Error("Could not generate the event token. Please try again.");
    return { token_number: token.token_number, already_issued: token.already_issued };
  });

/** The signed-in person's own tokens, with what they need to know on the day. */
export const listMyFacultyEventTokens = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await admin();
    const { data: tokens, error } = await db.from("faculty_event_tokens")
      .select("id,event_id,token_number,status,collected_at,created_at")
      .eq("customer_id", context.userId).eq("distributed", false).is("order_id", null).order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error("Could not load your tokens. Please try again.");
    if (!tokens.length) return [];
    const { data: events, error: eventError } = await db.from("faculty_events")
      .select("id,serial_number,name,category,event_date,event_time,venue,status,archived_at,approved_capacity,event_logo_path,canteen_id").in("id", [...new Set(tokens.map((token) => token.event_id))]);
    if (eventError) throw new Error("Could not load your tokens. Please try again.");
    const { data: canteens } = await db.from("canteens").select("id,name").in("id", [...new Set(events.map((event) => event.canteen_id))]);
    const paths = events.flatMap((event) => event.event_logo_path ?? []);
    const { data: signed } = paths.length ? await db.storage.from("faculty-event-logos").createSignedUrls(paths, 60 * 60) : { data: [] };
    return tokens.flatMap((token) => {
      const event = events.find(({ id }) => id === token.event_id);
      if (!event) return [];
      return [{
        id: token.id, number: token.token_number,
        state: token.status === "collected" ? "served" as const : token.status === "cancelled" || event.archived_at ? "cancelled" as const : event.status === "published" ? "ready" as const : "ended" as const,
        served_at: token.collected_at,
        event: { id: event.id, serial_number: event.serial_number, name: event.name, category: event.category, event_date: event.event_date, event_time: event.event_time, venue: event.venue, participants: event.approved_capacity },
        canteen: canteens?.find(({ id }) => id === event.canteen_id)?.name ?? "",
        image: signed?.find(({ path }) => path === event.event_logo_path)?.signedUrl ?? null,
      }];
    });
  });

/** Tokens for the organizer to hand out: always within the places the canteen approved. */
export const distributeFacultyEventTokens = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), count: z.number().int().min(1).max(500) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: made, error } = await db.rpc("hungry_distribute_faculty_event_tokens", { p_event_id: data.eventId, p_organizer_user_id: context.userId, p_count: data.count });
    if (error) throw new Error(eventProblem(error.message, {
      full: "There are not enough places left for that many tokens.", not_organizer: "Only the organizer can create tokens for this event.",
      invalid_or_closed: "This event is no longer open.", four_digit_capacity_limit: "This event has used all of its 9,999 token numbers.",
    }, "Could not create the tokens. Please try again."));
    return { made: made as number };
  });

export const cancelFacultyEventToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ tokenId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { error } = await db.rpc("hungry_cancel_faculty_event_token", { p_token_id: data.tokenId, p_organizer_user_id: context.userId });
    if (error) throw new Error(eventProblem(error.message, {
      token_not_issued: "This token was already served or cancelled.", not_organizer: "Only the organizer can cancel this token.",
    }, "Could not cancel this token. Please try again."));
    return { ok: true };
  });

export const requestAdditionalFacultyEventTokens = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), requestedCount: z.number().int().min(1).max(9999) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: result, error } = await db.rpc("hungry_request_faculty_event_tokens", {
      p_event_id: data.eventId,
      p_requester_user_id: context.userId,
      p_requested_count: data.requestedCount,
    });
    if (error) {
      if (error.message.includes("EVENT:insufficient_capacity")) throw new Error("There are not enough event places remaining for that request.");
      if (error.message.includes("EVENT:request_pending")) throw new Error("You already have an additional token request waiting for the canteen.");
      if (error.message.includes("EVENT:not_participant")) throw new Error("Join the participating canteen before requesting event tokens.");
      throw new Error("Could not request additional event tokens. Please try again.");
    }
    return result as { request_id: string; status: string; requested_count: number; tokens_remaining: number };
  });

export const resolveAdditionalFacultyEventTokens = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ requestId: z.string().uuid(), approve: z.boolean(), note: z.string().trim().max(500).default("") }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: result, error } = await db.rpc("hungry_resolve_faculty_event_token_request", {
      p_request_id: data.requestId,
      p_canteen_owner_id: context.userId,
      p_approve: data.approve,
      p_note: data.note,
    });
    if (error) {
      if (error.message.includes("EVENT:insufficient_capacity")) throw new Error("There is no longer enough event capacity to approve this request.");
      if (error.message.includes("EVENT:not_canteen_owner")) throw new Error("Only the participating canteen can review this token request.");
      throw new Error("This token request was already handled or could not be updated.");
    }
    return result as { status: string; requester_user_id: string; tokens: { token_number: string }[] };
  });

export const collectFacultyEventToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ tokenId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: status, error } = await db.rpc("hungry_collect_faculty_event_token", { p_token_id: data.tokenId, p_canteen_owner_id: context.userId });
    if (error) throw new Error(error.message.includes("EVENT:token_not_issued") ? "This event token has already been served or cancelled." : "You cannot verify this event token.");
    return { status };
  });

export const updateFacultyEventServedQuantities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ eventId: z.string().uuid(), quantities: z.record(z.string().trim().min(1).max(120), z.number().int().min(0).max(999999)) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { error } = await db.rpc("hungry_update_faculty_event_served_quantities", {
      p_event_id: data.eventId,
      p_canteen_owner_id: context.userId,
      p_quantities: data.quantities,
    });
    if (error) throw new Error("Could not save served quantities.");
    return { ok: true };
  });

export const publishFacultyEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    eventId: z.string().uuid(),
    confirmedFoodQuantities: eventFoodQuantities,
    confirmedFoodPrices: z.record(z.string().trim().min(1).max(120), z.number().int().min(0).max(10000000)),
    note: z.string().trim().max(500).default(""),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: result, error } = await db.rpc("hungry_publish_faculty_event", {
      p_event_id: data.eventId,
      p_canteen_owner_id: context.userId,
      p_confirmed_food_quantities: data.confirmedFoodQuantities,
      p_confirmed_food_prices: data.confirmedFoodPrices,
      p_note: data.note,
    });
    if (error) throw new Error("Could not publish this event.");
    await mailAboutEvent(data.eventId, "confirmed");
    return { status: result };
  });

export const resolveFacultyEventCapacity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    requestId: z.string().uuid(),
    approve: z.boolean(),
    note: z.string().trim().max(500).default(""),
    confirmedFoodQuantities: eventFoodQuantities.default({}),
    confirmedFoodPrices: z.record(z.string().trim().min(1).max(120), z.number().int().min(0).max(10000000)).default({}),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: result, error } = await db.rpc("hungry_resolve_faculty_event_capacity_request", {
      p_request_id: data.requestId,
      p_canteen_owner_id: context.userId,
      p_approve: data.approve,
      p_confirmed_food_quantities: data.confirmedFoodQuantities,
      p_confirmed_food_prices: data.confirmedFoodPrices,
      p_note: data.note,
    });
    if (error) throw new Error(error.message.includes("EVENT:not_canteen_owner") ? "You cannot confirm this event request." : "This request has already been handled or could not be updated.");
    return { status: result };
  });


/* ---------------- Public: approved canteen owner login ---------------- */
export const loginCanteenOwner = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({
    loginId: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{7}$/),
    code: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{7}$/),
  }).parse(input))
  .handler(async ({ data }) => {
    const db = await admin();
    const request = getRequest();
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const ip = forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
    const [ipKey, ownerKey] = await Promise.all([
      ownerLoginRateLimitKey(`ip:${ip}`),
      ownerLoginRateLimitKey(`owner:${data.loginId}`),
    ]);
    const { data: allowed, error: limitError } = await db.rpc("hungry_allow_canteen_owner_login", {
      p_ip_key: ipKey,
      p_owner_key: ownerKey,
    });
    if (limitError) throw new Error("Owner login is temporarily unavailable. Please try again later.");
    if (!allowed) {
      const { raiseAlert } = await import("@/lib/alerts.server");
      await raiseAlert({ key: "owner-login-blocked", category: "system", title: "Canteen owner logins are being blocked", detail: "Someone keeps trying after 5 wrong attempts. Each address and Owner ID is locked for 15 minutes at a time.", emailAfter: 5 });
      throw new Error("Too many login attempts. Wait 15 minutes and try again.");
    }

    const { data: credential, error: credentialError } = await db
      .from("canteen_owner_credentials")
      .select("canteen_id,login_id,code_salt,code_hash")
      .eq("login_id", data.loginId)
      .maybeSingle();
    if (credentialError) throw new Error("Owner login is temporarily unavailable. Please try again later.");
    const invalid = "Canteen Owner ID or Password Code is invalid, or this canteen is not approved.";
    if (!credential || !(await verifyOwnerCredentialPair(data.loginId, data.code, credential))) throw new Error(invalid);

    const { data: canteen, error: canteenError } = await db
      .from("canteens")
      .select("id,application_id,name,is_active,owner_user_id")
      .eq("id", credential.canteen_id)
      .maybeSingle();
    if (canteenError) throw new Error("Owner login is temporarily unavailable. Please try again later.");
    if (!canteen?.is_active || !canteen.application_id) throw new Error(invalid);
    const { data: application, error: applicationError } = await db
      .from("canteen_applications")
      .select("status,owner_name")
      .eq("id", canteen.application_id)
      .maybeSingle();
    if (applicationError) throw new Error("Owner login is temporarily unavailable. Please try again later.");
    if (!application || !canAccessOwnerCanteen(canteen.is_active, application.status)) throw new Error(invalid);

    const ownerEmail = `canteen-owner-${canteen.id}@owners.hungry.invalid`;
    let ownerUser: { id: string; email?: string } | null = null;
    if (canteen.owner_user_id) {
      const { data: current, error } = await db.auth.admin.getUserById(canteen.owner_user_id);
      // The account may have been deleted. It is made again below, so the owner is not locked out.
      if (error && error.status !== 404) throw new Error("Could not prepare your owner session. Please try again.");
      if (current.user?.email?.toLowerCase() === ownerEmail) ownerUser = current.user;
    }
    if (!ownerUser) {
      const { data: created, error } = await db.auth.admin.createUser({
        email: ownerEmail,
        email_confirm: true,
        user_metadata: { role: "canteen_owner", full_name: application.owner_name },
      });
      if (created.user) ownerUser = created.user;
      else if (error) ownerUser = await findAuthUserByEmail(db, ownerEmail);
      if (!ownerUser) throw new Error("Could not prepare your owner account. Please try again.");
    }
    if (canteen.owner_user_id !== ownerUser.id) {
      const { error } = await db.from("canteens").update({ owner_user_id: ownerUser.id }).eq("id", canteen.id);
      if (error) throw new Error("Could not link your owner account. Please try again.");
    }

    const { data: link, error: linkError } = await db.auth.admin.generateLink({ type: "magiclink", email: ownerEmail });
    if (linkError || !link.properties.hashed_token) throw new Error("Could not create a secure owner session. Please try again.");
    const { createClient } = await import("@supabase/supabase-js");
    const authUrl = process.env["SUPABASE_URL"];
    const publishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_ANON_KEY"];
    if (!authUrl || !publishableKey) throw new Error("Owner login is not configured. Please contact support.");
    const authClient = createClient(authUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: sessionData, error: sessionError } = await authClient.auth.verifyOtp({
      token_hash: link.properties.hashed_token,
      type: link.properties.verification_type,
    });
    if (sessionError || !sessionData.session) throw new Error("Could not create a secure owner session. Please try again.");
    return { accessToken: sessionData.session.access_token, refreshToken: sessionData.session.refresh_token };
  });

async function findAuthUserByEmail(db: Awaited<ReturnType<typeof admin>>, email: string) {
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data) throw new Error("Could not safely check for an existing owner account. Please try again.");
    const user = data.users.find((candidate) => candidate.email?.trim().toLowerCase() === email.toLowerCase());
    if (user) return user;
    if (data.users.length < 1000) return null;
  }
  throw new Error("Could not safely check for an existing owner account. Please try again.");
}

export const getCanteenOwnerAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({}).parse(input))
  .handler(async ({ context }) => {
    const db = await admin();
    const { data: canteen, error } = await db.from("canteens")
      .select("id,application_id,owner_user_id,is_active")
      .eq("owner_user_id", context.userId)
      .maybeSingle();
    if (error) throw new Error("Could not verify your approved canteen. Please try again.");
    if (!canteen || !canteen.application_id || !canteen.is_active) return { status: "missing" as const, linked: false };
    const { data: application, error: applicationError } = await db.from("canteen_applications")
      .select("status")
      .eq("id", canteen.application_id)
      .maybeSingle();
    if (applicationError) throw new Error("Could not verify your approved canteen. Please try again.");
    const status = (application?.status ?? "missing") as CanteenApplicationStatus;
    return { status, linked: canAccessOwnerCanteen(canteen.is_active, status) };
  });

const dailyHoursSchema = z.union([
  z.object({ open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/) }).refine(({ open, close }) => {
    if (open === "00:00" && close === "24:00") return true;
    const toMinutes = (value: string) => value === "24:00" ? 1440 : Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
    return toMinutes(close) > toMinutes(open);
  }, "Closing time must be after opening time."),
  z.null(),
]);
const weeklyHoursSchema = z.object(Object.fromEntries(WEEKDAYS.map(({ key }) => [key, dailyHoursSchema])) as Record<(typeof WEEKDAYS)[number]["key"], typeof dailyHoursSchema>);

export const saveCanteenAvailability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    availabilityMode: z.enum(["schedule", "open", "closed"]),
    operatingHours: weeklyHoursSchema,
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: canteen, error } = await db.from("canteens").update({
      availability_mode: data.availabilityMode,
      timezone: "Asia/Kolkata",
      operating_hours: data.operatingHours as unknown as import("@/integrations/supabase/types").Json,
    }).eq("owner_user_id", context.userId).eq("is_active", true)
      .select("id,availability_mode,timezone,operating_hours,is_active,visibility").maybeSingle();
    if (error) throw new Error("Could not save availability. Make sure database/011_canteen_availability.sql has been applied, then try again.");
    if (!canteen) throw new Error("Your approved canteen could not be found for this owner account.");
    return canteen;
  });

/** What the canteen adds to each parcel order for packaging. Orders already placed keep their price. */
export const saveParcelCharge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ parcelCharge: z.number().int().min(0).max(200, "The parcel charge can be up to ₹200.") }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: canteen, error } = await db.from("canteens").update({ parcel_charge: data.parcelCharge }).eq("owner_user_id", context.userId).eq("is_active", true).select("id,parcel_charge").maybeSingle();
    if (error || !canteen) throw new Error("Could not save the parcel charge. Please try again.");
    return canteen;
  });

/** Where customers collect an order with dishes from several counters. Orders already placed keep their way. */
export const saveCollectionMode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ mode: z.enum(["common", "individual"]) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = (await admin()) as unknown as SupabaseClient;
    const { data: canteen, error } = await db.from("canteens").update({ collection_mode: data.mode }).eq("owner_user_id", context.userId).eq("is_active", true).select("collection_mode").maybeSingle();
    if (error || !canteen) throw new Error("Could not save this setting. Please try again.");
    return { mode: canteen["collection_mode"] as "common" | "individual" };
  });

/** The owner chooses who can find the canteen, or pauses new orders. Orders already placed are not touched. */
export const saveOwnCanteenVisibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ visibility: z.enum(visibilities) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: own, error: readError } = await db.from("canteens").select("id,application_id,is_active").eq("owner_user_id", context.userId).maybeSingle();
    if (readError) throw new Error("Could not verify your approved canteen. Please try again.");
    const { data: application, error: applicationError } = own?.application_id
      ? await db.from("canteen_applications").select("status").eq("id", own.application_id).maybeSingle()
      : { data: null, error: null };
    if (applicationError) throw new Error("Could not verify your approved canteen. Please try again.");
    if (!own || !canAccessOwnerCanteen(own.is_active, (application?.status ?? "missing") as CanteenApplicationStatus)) {
      throw new Error("Your approved canteen could not be found for this owner account.");
    }
    const { data: canteen, error } = await db.from("canteens").update({ visibility: data.visibility })
      .eq("id", own.id).eq("owner_user_id", context.userId)
      .select("id,visibility").maybeSingle();
    if (error || !canteen) throw new Error("Could not save canteen visibility. Please try again.");
    return canteen;
  });

const MENU_IMAGE_BUCKET = "canteen-menu-images";
const MENU_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
const MENU_IMAGE_BUCKET_OPTIONS = {
  public: true,
  fileSizeLimit: 8 * 1024 * 1024,
  allowedMimeTypes: [...MENU_IMAGE_TYPES],
};

/** Creates a short-lived, one-path upload token only after verifying the approved canteen owner. */
export const createCanteenMenuImageUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    canteenId: z.string().uuid(),
    contentType: z.enum(MENU_IMAGE_TYPES),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: canteen, error: canteenError } = await db
      .from("canteens")
      .select("id,application_id,is_active")
      .eq("id", data.canteenId)
      .eq("owner_user_id", context.userId)
      .maybeSingle();
    if (canteenError) throw new Error("Could not verify canteen image upload access.");
    if (!canteen?.is_active || !canteen.application_id) throw new Error("Only the approved canteen owner can upload menu images.");

    const { data: application, error: applicationError } = await db
      .from("canteen_applications")
      .select("status")
      .eq("id", canteen.application_id)
      .maybeSingle();
    if (applicationError) throw new Error("Could not verify canteen approval for image upload.");
    if (!canAccessOwnerCanteen(canteen.is_active, (application?.status ?? "missing") as CanteenApplicationStatus)) {
      throw new Error("Only the approved canteen owner can upload menu images.");
    }

    const extensionByType: Record<(typeof MENU_IMAGE_TYPES)[number], string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/avif": "avif",
    };
    const path = `${canteen.id}/${crypto.randomUUID()}.${extensionByType[data.contentType]}`;
    const storage = db.storage.from(MENU_IMAGE_BUCKET);
    const { data: bucket, error: bucketError } = await db.storage.getBucket(MENU_IMAGE_BUCKET);
    const bucketMissing = bucketError && (bucketError.statusCode === "404" || /bucket not found/i.test(bucketError.message));
    if (bucketError && !bucketMissing) throw new Error("Could not check the food image storage bucket.");

    if (!bucket) {
      const { error: createError } = await db.storage.createBucket(MENU_IMAGE_BUCKET, MENU_IMAGE_BUCKET_OPTIONS);
      if (createError && !/already exists|duplicate/i.test(createError.message)) {
        throw new Error("Food image storage is not ready. Please contact support.");
      }
    } else if (
      !bucket.public ||
      bucket.file_size_limit !== MENU_IMAGE_BUCKET_OPTIONS.fileSizeLimit ||
      MENU_IMAGE_TYPES.some((type) => !bucket.allowed_mime_types?.includes(type)) ||
      bucket.allowed_mime_types?.length !== MENU_IMAGE_TYPES.length
    ) {
      const { error: updateError } = await db.storage.updateBucket(MENU_IMAGE_BUCKET, MENU_IMAGE_BUCKET_OPTIONS);
      if (updateError) throw new Error("Could not configure secure food image storage.");
    }

    const { data: signed, error: signedError } = await storage.createSignedUploadUrl(path);
    if (signedError || !signed) throw new Error("Could not prepare the food image upload. Please try again.");
    return {
      path,
      token: signed.token,
      publicUrl: storage.getPublicUrl(path).data.publicUrl,
    };
  });

/* ---------------- Admin actions ---------------- */
async function assertAdmin(ctx: { supabase: SupabaseClient; userId: string }) {
  const { data, error } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (error) {
    // The question itself failed, which is not the same as "not an admin". Still refused.
    console.error("[admin] role check failed:", error.message);
    throw new Error("Could not check your admin access. Please try again.");
  }
  if (data) return;
  const { raiseAlert } = await import("@/lib/alerts.server");
  await raiseAlert({ key: "admin-forbidden", category: "system", title: "Someone without admin access tried admin actions", detail: `They were refused. Account: ${ctx.userId}`, emailAfter: 3 });
  throw new Error("Forbidden");
}

export type AdminEvent = {
  id: string; name: string; organizer: string; organizer_name: string; status: string; archived: boolean; event_date: string | null; event_time: string | null; venue: string;
  canteen_name: string; university_name: string; places: number; given: number; served: number; served_by_staff: number; created_at: string; completed_at: string | null;
};
/** The latest 300 events for admins. The database leaves out access codes, quotations, budgets and notes. */
export const listAdminEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminEvent[]> => {
    await assertAdmin(context);
    const { data, error } = await ((await admin()) as unknown as SupabaseClient).rpc("hungry_admin_events");
    if (error) { console.error("[admin] events not loaded:", error.message); throw new Error("Events could not be loaded."); }
    return (data ?? []) as AdminEvent[];
  });

export type AdminFaculty = { user_id: string; full_name: string; email: string; registration_number: string | null; canteen_name: string | null; university_name: string | null; status: "waiting" | "approved" | "rejected"; requested_at: string; decided_at: string | null };
export const listFacultyApprovals = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminFaculty[]> => {
    await assertAdmin(context);
    const { data, error } = await ((await admin()) as unknown as SupabaseClient).rpc("hungry_admin_faculty");
    if (error) { console.error("[admin] faculty not loaded:", error.message); throw new Error("Faculty members could not be loaded."); }
    return (data ?? []) as AdminFaculty[];
  });
export const decideFacultyApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid(), approve: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await ((await admin()) as unknown as SupabaseClient).rpc("hungry_decide_faculty", { p_user: data.userId, p_admin: context.userId, p_approve: data.approve });
    if (error) { console.error("[admin] faculty not decided:", error.message); throw new Error("Could not save this. Please try again."); }
    return { ok: true };
  });

export type AdminToday = { orders: number; money: number; collected: number; uncollected: number; preparing: number; ready: number; late: number; faculty: number };
/** The numbers on the admin's first page. */
export const getAdminToday = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminToday> => {
    await assertAdmin(context);
    const { data, error } = await ((await admin()) as unknown as SupabaseClient).rpc("hungry_admin_today");
    if (error) { console.error("[admin] today not loaded:", error.message); throw new Error("Today's numbers could not be loaded."); }
    return data as AdminToday;
  });

/**
 * Writes who did a sensitive thing before it happens. If it cannot be recorded, the action does not go ahead.
 * Never pass a password code, hash or token here.
 */
async function recordAdminAction(db: Awaited<ReturnType<typeof admin>>, context: { userId: string; claims?: unknown }, title: string, detail: string) {
  const email = (context.claims as { email?: string } | undefined)?.email;
  const log = (db as unknown as SupabaseClient).from("admin_activity");
  const { data, error } = await log.insert({ category: "canteens", severity: "attention", title, detail: `${detail} By ${email || "admin"} (${context.userId}).`.slice(0, 500) }).select("id").single();
  if (error || !data) {
    console.error("[admin] action not recorded:", error?.message);
    throw new Error("This could not be written to the security log, so nothing was changed. Please try again.");
  }
  return { failed: async () => { await (db as unknown as SupabaseClient).from("admin_activity").update({ title: `${title}: failed, nothing changed` }).eq("id", data.id); } };
}

export const approveApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), locationVerified: z.boolean().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { data: app } = await db.from("canteen_applications").select("*").eq("id", data.id).maybeSingle();
    if (!app) throw new Error("Application not found");
    if (app.status !== "pending") throw new Error("Application was already reviewed");
    // Applications sent before map locations existed have no pin; those owners add one from their dashboard.
    const hasLocation = app.address != null && app.latitude != null && app.longitude != null;
    if (hasLocation && data.locationVerified !== true) throw new Error("Check the address and map pin before approving this canteen.");
    let code = "";
    for (let i = 0; i < 10; i++) {
      const c = generateCanteenCode();
      const [{ count: canteenCount, error: canteenError }, { count: ownerIdCount, error: ownerIdError }] = await Promise.all([
        db.from("canteens").select("id", { count: "exact", head: true }).eq("code", c),
        db.from("canteen_owner_credentials").select("canteen_id", { count: "exact", head: true }).eq("login_id", c),
      ]);
      if (canteenError || ownerIdError) throw new Error("Could not check canteen code availability");
      if (!canteenCount && !ownerIdCount) {
        code = c;
        break;
      }
    }
    if (!code) throw new Error("Could not generate a unique code, try again");
    let ownerLoginId = "";
    let ownerLoginCode = "";
    for (let i = 0; i < 10; i++) {
      const pair = generateOwnerCredentialPair(code);
      const [{ count: ownerIdCount, error: ownerIdError }, { count: customerCodeCount, error: customerCodeError }] = await Promise.all([
        db.from("canteen_owner_credentials").select("canteen_id", { count: "exact", head: true }).eq("login_id", pair.loginId),
        db.from("canteens").select("id", { count: "exact", head: true }).eq("code", pair.loginId),
      ]);
      if (ownerIdError || customerCodeError) throw new Error("Could not check owner ID availability");
      if (!ownerIdCount && !customerCodeCount) { ownerLoginId = pair.loginId; ownerLoginCode = pair.loginCode; break; }
    }
    if (!ownerLoginId) throw new Error("Could not generate a unique owner ID, try again");
    const codeHash = await hashOwnerLoginCode(ownerLoginCode);
    // Claim the application first so two admins can't approve it twice.
    const { data: claimed } = await db
      .from("canteen_applications")
      .update({ status: "approved", reviewed_at: new Date().toISOString() })
      .eq("id", app.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (!claimed) throw new Error("Application was already reviewed");
    const { data: canteen, error } = await db.from("canteens").insert({
      code,
      application_id: app.id,
      name: app.canteen_name,
      university_name: app.university_name,
      campus_location: app.campus_location,
      ...(hasLocation ? { address: app.address, latitude: app.latitude, longitude: app.longitude, location_approved_at: new Date().toISOString(), location_approved_by: context.userId } : {}),
      contact_email: app.contact_email,
    }).select("id").single();
    if (error || !canteen) {
      await db.from("canteen_applications").update({ status: "pending", reviewed_at: null }).eq("id", app.id);
      throw new Error("Could not create canteen");
    }
    const { error: credentialsError } = await db.from("canteen_owner_credentials").insert({
      canteen_id: canteen.id,
      login_id: ownerLoginId,
      code_salt: codeHash.salt,
      code_hash: codeHash.hash,
    });
    if (credentialsError) {
      await db.from("canteens").delete().eq("application_id", app.id);
      await db.from("canteen_applications").update({ status: "pending", reviewed_at: null }).eq("id", app.id);
      throw new Error("Could not securely prepare owner login credentials");
    }
    const { sendCanteenEmail } = await import("@/lib/canteen-email.server");
    const email = await sendCanteenEmail("approved", app.contact_email, {
      canteenName: app.canteen_name,
      university: app.university_name,
      code,
      ownerLoginId,
      ownerLoginCode,
      installUrl: canteenDashboardInstallUrl(),
    }, app.id);
    return { code, ownerLoginId, ownerLoginCode, emailSent: email.sent };
  });

/** Owner IDs for the admin's canteen list. The Owner Password Code is only stored as a hash and is never sent. */
export const listCanteenOwnerIds = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { data, error } = await db.from("canteen_owner_credentials").select("canteen_id,login_id");
    if (error) throw new Error("Could not load the Canteen Owner IDs.");
    return data;
  });

/**
 * Makes a new Owner Password Code, emails it to the owner and returns it once to the admin who asked.
 * Only its hash is stored, so it can never be read again. The Owner ID stays the same; a canteen without one gets its first ID.
 */
export const issueCanteenOwnerCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ canteenId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { data: canteen, error } = await db.from("canteens")
      .select("id,application_id,code,name,university_name,contact_email,is_active")
      .eq("id", data.canteenId).maybeSingle();
    if (error || !canteen?.application_id || !canteen.is_active) throw new Error("Could not find an active approved canteen.");
    const { data: application, error: applicationError } = await db.from("canteen_applications")
      .select("status").eq("id", canteen.application_id).maybeSingle();
    if (applicationError || !canAccessOwnerCanteen(canteen.is_active, application?.status)) throw new Error("Only approved canteens can receive owner credentials.");
    let loginId = "";
    let loginCode = "";
    const { data: current, error: currentError } = await db.from("canteen_owner_credentials").select("login_id").eq("canteen_id", canteen.id).maybeSingle();
    if (currentError) throw new Error("Could not check the current Owner ID. Please try again.");
    if (current) {
      loginId = current.login_id;
      do loginCode = generateOwnerCredentialPair(canteen.code).loginCode; while (loginCode === loginId);
    }
    for (let attempt = 0; attempt < 10 && !loginId; attempt++) {
      const pair = generateOwnerCredentialPair(canteen.code);
      const [{ count: ownerIdCount, error: ownerIdError }, { count: customerCodeCount, error: customerCodeError }] = await Promise.all([
        db.from("canteen_owner_credentials").select("canteen_id", { count: "exact", head: true }).eq("login_id", pair.loginId),
        db.from("canteens").select("id", { count: "exact", head: true }).eq("code", pair.loginId),
      ]);
      if (ownerIdError || customerCodeError) throw new Error("Could not check owner ID availability");
      if (!ownerIdCount && !customerCodeCount) { loginId = pair.loginId; loginCode = pair.loginCode; break; }
    }
    if (!loginId) throw new Error("Could not generate a unique owner ID, try again");
    const hashed = await hashOwnerLoginCode(loginCode);
    const record = await recordAdminAction(db, context, current ? "Owner Password Code reset" : "Owner ID and Password Code generated", `${canteen.name}, ${canteen.university_name}. The new code was shown once to the admin.`);
    const { error: saveError } = await db.from("canteen_owner_credentials").upsert({
      canteen_id: canteen.id,
      login_id: loginId,
      code_salt: hashed.salt,
      code_hash: hashed.hash,
    }, { onConflict: "canteen_id" });
    if (saveError) {
      await record.failed();
      throw new Error("Could not save owner credentials. Please try again.");
    }
    const { sendCanteenEmail } = await import("@/lib/canteen-email.server");
    const email = await sendCanteenEmail("approved", canteen.contact_email, {
      canteenName: canteen.name,
      university: canteen.university_name,
      code: canteen.code,
      ownerLoginId: loginId,
      ownerLoginCode: loginCode,
      installUrl: canteenDashboardInstallUrl(),
    }, canteen.application_id);
    return { ownerLoginId: loginId, ownerLoginCode: loginCode, emailSent: email.sent };
  });

export const rejectApplication = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { data: app } = await db
      .from("canteen_applications")
      .update({ status: "rejected", reviewed_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("status", "pending")
      .select("*")
      .maybeSingle();
    if (!app) throw new Error("Application not pending");
    const { sendCanteenEmail } = await import("@/lib/canteen-email.server");
    const email = await sendCanteenEmail("rejected", app.contact_email, { canteenName: app.canteen_name, university: app.university_name }, app.id);
    return { ok: true, emailSent: email.sent };
  });

/** The owner asks for a new address or pin. Customers keep seeing the approved one until HUNGRY Z accepts it. */
export const requestCanteenLocationChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => canteenLocationSchema.parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { error } = await db.rpc("hungry_request_canteen_location", { p_owner: context.userId, p_address: data.address, p_latitude: data.latitude, p_longitude: data.longitude });
    if (error?.message.includes("HUNGRY:canteen_not_found")) throw new Error("Your approved canteen could not be found for this owner account.");
    if (error) throw new Error("Could not send the location for approval. Please try again.");
    return { ok: true };
  });

export const reviewCanteenLocationChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), approve: z.boolean(), note: z.string().trim().max(300).default("") }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { error } = await db.rpc("hungry_review_canteen_location", { p_request: data.id, p_admin: context.userId, p_approve: data.approve, p_note: data.note });
    if (error?.message.includes("HUNGRY:location_already_reviewed")) throw new Error("This location was already reviewed or the owner sent a newer one. Refresh and check again.");
    if (error) throw new Error("Could not save the location decision. Please try again.");
    return { ok: true };
  });

export const setCanteenVisibility = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), visibility: z.enum(visibilities) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { error } = await db.from("canteens").update({ visibility: data.visibility }).eq("id", data.id);
    if (error) throw new Error("Could not update canteen");
    return { ok: true };
  });

const couponInput = z
  .object({
    code: couponCodeSchema,
    description: z.string().trim().max(200).default(""),
    discountType: z.enum(["percent", "flat"]),
    discountValue: z.number().int().min(1).max(100000),
    maxDiscount: z.number().int().min(1).max(100000).nullable(),
    minOrderValue: z.number().int().min(0).max(100000),
    startsAt: z.string().datetime().nullable(),
    expiresAt: z.string().datetime().nullable(),
    usageLimit: z.number().int().min(1).max(1000000).nullable(),
    perUserLimit: z.number().int().min(1).max(100),
    canteenId: z.string().uuid().nullable(),
    eligibleRoles: z.array(z.enum(["student", "faculty", "guest"])).max(3).nullable(),
    firstOrderOnly: z.boolean(),
  })
  .refine((v) => v.discountType !== "percent" || v.discountValue <= 100, { message: "Percent discounts must be 1–100", path: ["discountValue"] })
  .refine((v) => !v.startsAt || !v.expiresAt || new Date(v.expiresAt) > new Date(v.startsAt), { message: "Expiry must be after start", path: ["expiresAt"] });

export const createCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => couponInput.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { error } = await db.from("coupons").insert({
      code: data.code,
      description: data.description,
      discount_type: data.discountType,
      discount_value: data.discountValue,
      max_discount: data.maxDiscount,
      min_order_value: data.minOrderValue,
      starts_at: data.startsAt,
      expires_at: data.expiresAt,
      usage_limit: data.usageLimit,
      per_user_limit: data.perUserLimit,
      canteen_id: data.canteenId,
      eligible_roles: data.eligibleRoles && data.eligibleRoles.length ? data.eligibleRoles : null,
      first_order_only: data.firstOrderOnly,
    });
    if (error) throw new Error(error.code === "23505" ? "A coupon with this code already exists." : "Could not create coupon.");
    return { ok: true };
  });

export const setCouponActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), active: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { error } = await db.from("coupons").update({ active: data.active }).eq("id", data.id);
    if (error) throw new Error("Could not update coupon.");
    return { ok: true };
  });

/** A customer asks for a refund in the app. Our own records supply the payment and amount, and an admin decides. */
export const requestRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    orderId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid().optional(),
    reason: z.string().trim().min(10, "Please describe the problem in a few more words.").max(480),
  }).refine((d) => !!d.orderId !== !!d.subscriptionId, "Choose one order or subscription.").parse(input))
  .handler(async ({ data, context }) => {
    const refunds = await import("@/lib/refunds.server");
    await refunds.requestOwnRefund(context.userId, data);
    return { ok: true };
  });

/** Records a refund request a customer emailed to HUNGRY Z. An admin still has to approve or decline it. */
export const openRefundRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    orderNumber: z.string().trim().toUpperCase().min(4, "Enter the Order ID or invoice number").max(40),
    paymentReference: z.string().trim().min(4, "Enter the payment reference").max(80),
    reason: z.string().trim().min(3, "Enter the reason").max(480),
    invoiceReceived: z.boolean().refine((on) => on, "Check that the customer attached their invoice."),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const loose = db as unknown as { from: (table: string) => any };
    const { openRefund } = await import("@/lib/refunds.server");
    const request = { source: "request" as const, reason: data.reason, paymentReference: data.paymentReference, invoiceReceived: data.invoiceReceived };
    const wrongPayment = "This payment reference belongs to a different purchase. Please check it.";
    const paymentId = /^pay_/i.test(data.paymentReference) ? data.paymentReference : null;
    if (data.orderNumber.startsWith("HZS")) {
      const { data: s } = await loose.from("subscriptions").select("id,razorpay_payment_id").eq("invoice_number", data.orderNumber).maybeSingle();
      if (!s) throw new Error("No subscription has this invoice number.");
      if (paymentId && s.razorpay_payment_id !== paymentId) throw new Error(wrongPayment);
      const opened = await openRefund({ ...request, subscriptionId: s.id });
      return { ok: true, id: opened!.refund.id, orderNumber: data.orderNumber, emailed: opened!.emailed };
    }
    const { data: o } = await db.from("orders").select("*").eq("order_number", data.orderNumber).maybeSingle();
    if (!o) throw new Error("No order has this Order ID.");
    if (!canOpenRefund(o)) throw new Error("Only a paid order that is not already refunded can be refunded here.");
    if (paymentId) {
      const { data: payment } = await db.from("payments").select("id").eq("order_id", o.id).eq("razorpay_payment_id", paymentId).maybeSingle();
      if (!payment) throw new Error(wrongPayment);
    }
    const opened = await openRefund({ ...request, orderId: o.id });
    return { ok: true, id: opened!.refund.id, orderNumber: o.order_number, emailed: opened!.emailed };
  });

const refundId = (input: unknown) => z.object({ id: z.string().uuid() }).parse(input);

export const approveRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(refundId)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const refunds = await import("@/lib/refunds.server");
    return refunds.approveRefund(data.id, context.userId);
  });

export const rejectRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), note: z.string().trim().min(REFUND_REASON_MIN, REFUND_REASON_NEEDED).max(480) }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const refunds = await import("@/lib/refunds.server");
    return refunds.rejectRefund(data.id, context.userId, data.note);
  });

/** Asks Razorpay what happened to an approved refund. */
export const checkRefundStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(refundId)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const refunds = await import("@/lib/refunds.server");
    return refunds.checkRefund(data.id);
  });

/** Shows an admin what Razorpay says about this payment and our access to refunds. Never sends money. */
export const inspectRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(refundId)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const refunds = await import("@/lib/refunds.server");
    return refunds.inspectRefund(data.id);
  });

/** Runs when an admin opens Refunds, in case a webhook was lost. Never sends money. */
export const checkOpenRefunds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const refunds = await import("@/lib/refunds.server");
    return refunds.checkOpenRefunds();
  });

/* ---------------- Customers ---------------- */
async function setCurrentCanteen(userId: string, canteenId: string) {
  const db = await admin();
  const { data: p, error } = await db.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (error || !p || !isCustomerRole(p.role)) throw new Error("Only student, faculty and guest accounts can join a canteen.");
  const { error: updateError } = await db.from("profiles").update({ current_canteen_id: canteenId }).eq("id", userId);
  if (updateError) throw new Error("Could not save your canteen. Please try again.");
}

async function getCustomerUserId(accessToken?: string) {
  const authorization = getRequest().headers.get("authorization");
  const bearerToken = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  const token = accessToken || bearerToken;
  if (!token) {
    throw new Error("This page is out of date. Refresh the page and try again.");
  }
  if (token.length < 20 || token.length > 8192) {
    throw new Error("Your session has expired. Please sign in again.");
  }
  const db = await admin();
  const { data: { user }, error } = await db.auth.getUser(token);
  if (error || !user) throw new Error("Your session has expired. Please sign in again.");
  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || !profile || !isCustomerRole(profile.role)) {
    throw new Error("Only student, faculty and guest accounts can join a canteen.");
  }
  return user.id;
}

export const ensureWelcomeEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { sendWelcomeOnce } = await import("@/lib/orders.server");
    return sendWelcomeOnce(context.userId);
  });

/** Sends a registration receipt only for a persisted student, faculty, or guest account. */
/** Same Privacy Policy / Terms version the sign-up trigger records. */
const CUSTOMER_TERMS_VERSION = "2026-11-19-ai-15-order";

/**
 * One-time profile for a customer who signed up with Google. Google does not send a role or
 * registration number, so the auth.users trigger creates no profile. This applies the same
 * rules as public.handle_new_user and records the same consent fields.
 */
export const completeGoogleProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      role: z.enum(["student", "faculty", "guest"]),
      fullName: z.string().trim().min(2).max(100),
      registrationNumber: z.string().trim().max(40).optional().default(""),
      acceptedTerms: z.literal(true),
    }).refine((v) => v.role === "guest" || v.registrationNumber.length > 0, { path: ["registrationNumber"], message: "Registration number is required for students and faculty" }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: authResult, error: authError } = await db.auth.admin.getUserById(context.userId);
    const user = authResult?.user;
    if (authError || !user?.email) throw new Error("We couldn't verify your account. Please sign in again.");
    const viaGoogle = (user.identities ?? []).some((identity) => identity.provider === "google");
    const metaRole = String((user.user_metadata as Record<string, unknown> | null)?.["role"] ?? "").trim();
    if (!viaGoogle || metaRole) throw new Error("This account can't be set up here.");
    const [{ data: existing }, { data: owned }, { data: isAdmin }] = await Promise.all([
      db.from("profiles").select("id").eq("id", user.id).maybeSingle(),
      db.from("canteens").select("id").eq("owner_user_id", user.id).limit(1),
      db.rpc("has_role", { _user_id: user.id, _role: "admin" }),
    ]);
    if (existing) return { ok: true, alreadyComplete: true };
    if (owned?.length || isAdmin) throw new Error("This account can't be set up here.");
    const now = new Date().toISOString();
    const row = {
      id: user.id,
      role: data.role,
      full_name: data.fullName,
      registration_number: data.registrationNumber || null,
      email: user.email,
      privacy_accepted_at: now,
      privacy_version: CUSTOMER_TERMS_VERSION,
      terms_accepted_at: now,
      terms_version: CUSTOMER_TERMS_VERSION,
    };
    const { error } = await db.from("profiles").insert(row as never);
    if (error) {
      if (error.code === "23505") return { ok: true, alreadyComplete: true };
      console.error("[completeGoogleProfile] insert failed", error.code);
      throw new Error("We couldn't save your profile. Please try again.");
    }
    return { ok: true, alreadyComplete: false };
  });

/**
 * Self-service account deletion for students, faculty and guests.
 * Orders, payments and refunds have no foreign key to auth.users, so they are kept (with the
 * customer name removed) for accounting and disputes. Deleting the auth user cascades to the
 * profile, notifications, push subscriptions, preferences and scanner usage. Faculty events and
 * event tokens also cascade, so deletion is refused while any of them is still active.
 */
export const deleteOwnAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ confirm: z.literal("DELETE") }).parse(input))
  .handler(async ({ context }) => {
    const db = await admin();
    const userId = context.userId;
    const [{ data: profile }, { data: owned }, { data: isAdmin }] = await Promise.all([
      db.from("profiles").select("id,full_name,email,role").eq("id", userId).maybeSingle(),
      db.from("canteens").select("id").eq("owner_user_id", userId).limit(1),
      db.rpc("has_role", { _user_id: userId, _role: "admin" }),
    ]);
    if (!profile || !["student", "faculty", "guest"].includes(profile.role) || owned?.length || isAdmin) {
      throw new Error("This account can't be deleted from here. Contact official@flamesone.com.");
    }
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const loose = db as unknown as { from: (table: string) => any };
    const [activeOrders, openRefunds, upcomingEvents, liveTokens, pendingTokenRequests] = await Promise.all([
      db.from("orders").select("id", { count: "exact", head: true }).eq("user_id", userId).in("status", ["pending_payment", "placed", "preparing", "ready"]),
      db.from("refunds").select("id", { count: "exact", head: true }).eq("user_id", userId).in("status", ["requested", "processing"]),
      loose.from("faculty_events").select("id", { count: "exact", head: true }).eq("faculty_user_id", userId).is("archived_at", null).gte("event_date", today),
      loose.from("faculty_event_tokens").select("id", { count: "exact", head: true }).eq("customer_id", userId).eq("status", "issued"),
      loose.from("faculty_event_token_requests").select("id", { count: "exact", head: true }).eq("requester_user_id", userId).eq("status", "pending"),
    ]);
    const checks = [activeOrders, openRefunds, upcomingEvents, liveTokens, pendingTokenRequests] as { count: number | null; error: unknown }[];
    if (checks.some((c) => c.error)) throw new Error("We couldn't check your account right now. Please try again.");
    if ((activeOrders.count ?? 0) > 0) throw new Error("You have an order in progress. Please collect or cancel it before deleting your account.");
    if ((openRefunds.count ?? 0) > 0) throw new Error("A refund is still being processed. Please wait for it to finish before deleting your account.");
    if ((upcomingEvents.count ?? 0) > 0) throw new Error("You have an upcoming faculty event. Please complete or cancel it with the canteen before deleting your account.");
    if ((liveTokens.count ?? 0) + (pendingTokenRequests.count ?? 0) > 0) throw new Error("You have an unused event token or a pending token request. Please use or cancel it before deleting your account.");

    // Keep order history for accounting and disputes, without the customer's name.
    const { error: anonError } = await db.from("orders").update({ customer_name: "Deleted account" }).eq("user_id", userId);
    if (anonError) throw new Error("We couldn't delete your account right now. Please try again.");

    const { accountDeletedEmail } = await import("@/lib/email-templates");
    const { sendEmail } = await import("@/lib/mailer.server");
    await sendEmail("account_deleted", profile.email, accountDeletedEmail({ name: profile.full_name }), `account-deleted:${userId}`).catch(() => null);

    const { error: deleteError } = await db.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error("[deleteOwnAccount] auth delete failed", deleteError.message);
      throw new Error("We couldn't delete your account right now. Please try again or contact official@flamesone.com.");
    }
    return { ok: true };
  });

export const sendRegistrationConfirmation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const db = await admin();
    const [{ data: authResult, error: authError }, { data: profile, error: profileError }] = await Promise.all([
      db.auth.admin.getUserById(data.userId),
      db.from("profiles").select("email,full_name,role").eq("id", data.userId).maybeSingle(),
    ]);
    if (authError || profileError || !authResult.user || !profile ||
      !authResult.user.email || authResult.user.email.toLowerCase() !== profile.email.toLowerCase() ||
      !["student", "faculty", "guest"].includes(profile.role)) {
      return { sent: false, reason: "registration_not_verified" };
    }
    const { registrationConfirmationEmail } = await import("@/lib/email-templates");
    const { sendEmailOnce } = await import("@/lib/mailer.server");
    return sendEmailOnce(
      "registration_confirmation",
      profile.email,
      registrationConfirmationEmail({ name: profile.full_name, registrationType: "customer" }),
      `registration:${data.userId}`,
    );
  });

export const submitSupportRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    submissionId: z.string().uuid(),
    category: z.enum(["Rate Us", "Feedback", "Suggestion", "Enquiry", "Complaint", "Report an issue", "Order issue", "Payment issue", "Operational issue", "Other"]),
    description: z.string().trim().max(2000),
    orderId: z.string().trim().max(80).optional().default(""),
    rating: z.number().int().min(1).max(5).optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const [{ data: profile }, { data: canteen }] = await Promise.all([
      db.from("profiles").select("full_name,email,role,current_canteen_id").eq("id", context.userId).maybeSingle(),
      // An owner can have more than one canteen.
      db.from("canteens").select("id,name,contact_email").eq("owner_user_id", context.userId).order("created_at").limit(1).maybeSingle(),
    ]);
    const staff = profile || canteen ? null : await (await import("@/lib/staff.server")).workingStaff(context.userId, context.claims);
    if (!profile && !canteen && !staff) throw new Error("Your HUNGRY Z account could not be verified. Please sign in again.");
    const isOwner = !!canteen;
    const senderName = canteen ? canteen.name : staff ? staff.name : profile!.full_name || profile!.email || "Customer";
    const senderEmail = canteen ? canteen.contact_email : staff ? staff.email : profile!.email;
    const role = canteen ? "Canteen owner" : staff ? "Canteen staff" : profile!.role || "customer";
    let canteenId = canteen?.id ?? staff?.canteenId ?? profile?.current_canteen_id ?? null;

    if (data.category === "Rate Us" && !data.rating) throw new Error("Choose a star rating before sending.");
    if (data.category !== "Rate Us" && data.rating !== undefined) throw new Error("A star rating is only accepted with Rate Us feedback.");
    // Stars say enough on their own. Everything else needs a few words.
    const description = data.description.length >= 3 ? data.description : data.rating ? `${data.rating}-star rating${data.description ? `: ${data.description}` : ", without a comment"}.` : "";
    if (!description) throw new Error("Please add a few details before sending.");
    let orderNumber = "";
    if (data.orderId) {
      const { data: order } = await db.from("orders").select("id,user_id,canteen_id,order_number").eq("order_number", data.orderId.replace(/^#/, "").toUpperCase()).maybeSingle();
      if (order && (isOwner || staff ? order.canteen_id === canteenId : order.user_id === context.userId)) {
        orderNumber = order.order_number;
        // The canteen that served the order, even if the customer has switched to another one since.
        canteenId = order.canteen_id;
      } else {
        // A mistyped Order ID must not stop the message. The support team sees that it was not checked.
        orderNumber = `${data.orderId.slice(0, 40)} (not found for this account)`;
      }
    }

    const submittedAt = new Date().toISOString();
    const { data: existingRequest, error: lookupError } = await db.from("support_requests")
      .select("id,user_id")
      .eq("submission_id", data.submissionId)
      .maybeSingle();
    if (lookupError) throw new Error("Could not save your support request. Please try again.");
    if (existingRequest && existingRequest.user_id !== context.userId) throw new Error("This submission has already been used. Refresh the form and try again.");

    let supportRequestId = existingRequest?.id;
    if (supportRequestId) {
      const { error } = await db.from("support_requests").update({
        category: data.category,
        description,
        order_number: orderNumber,
        rating: data.rating ?? null,
      }).eq("id", supportRequestId);
      if (error) throw new Error("Could not update your saved support request. Please try again.");
    } else {
      const { data: savedRequest, error } = await db.from("support_requests").insert({
        submission_id: data.submissionId,
        user_id: context.userId,
        canteen_id: canteenId,
        sender_name: senderName,
        sender_email: senderEmail ?? "",
        sender_role: role,
        category: data.category,
        description,
        order_number: orderNumber,
        rating: data.rating ?? null,
      }).select("id").single();
      if (error || !savedRequest) throw new Error("Could not save your support request. Please try again.");
      supportRequestId = savedRequest.id;
    }

    // The message is saved and listed in Admin > Support, so a mail problem from here on is never the sender's problem.
    const { emailAdminAbout } = await import("@/lib/admin-mail.server");
    await emailAdminAbout("support", supportRequestId);

    const templates = await import("@/lib/email-templates");
    const { sendEmailOnce } = await import("@/lib/mailer.server");
    const needsAnswer = !["Rate Us", "Feedback"].includes(data.category);
    const confirmation = senderEmail && needsAnswer
      ? await sendEmailOnce("support_confirmation", senderEmail, templates.supportConfirmationEmail({ senderName, role, category: data.category, submittedAt, orderId: orderNumber }), `support:${data.submissionId}`)
      : { sent: false };
    return { sent: true, confirmationSent: confirmation.sent };
  });

/** Marks messages as read for every admin, together with their alerts in the bell. */
async function markSupportSeen(db: Awaited<ReturnType<typeof admin>>, ids: string[]) {
  const { error } = await (db as unknown as { rpc: (name: string, args: object) => PromiseLike<{ error: { message: string } | null }> }).rpc("hungry_mark_support_seen", { p_ids: ids });
  if (error) console.error("[support] could not mark as read", error.message);
  return !error;
}

export const markSupportRequestsSeen = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (!(await markSupportSeen(await admin(), data.ids))) throw new Error("Could not mark this as read. Please try again.");
    return { ok: true };
  });

/** An admin answers a message. The answer is emailed and shown in the sender's notifications. */
export const replySupportRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), reply: z.string().trim().min(2, "Write your answer first.").max(3000) }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { data: request, error } = await db.from("support_requests").select("*").eq("id", data.id).maybeSingle();
    if (error || !request) throw new Error("This message could not be found. Refresh and try again.");
    if (request.reply === data.reply) throw new Error("This answer was already sent.");
    const repliedAt = new Date().toISOString();
    // Two admins answering at the same moment: only the first answer is saved and sent.
    let update = db.from("support_requests").update({ reply: data.reply, status: "answered", replied_at: repliedAt, replied_by: context.userId }).eq("id", request.id);
    update = request.replied_at ? update.eq("replied_at", request.replied_at) : update.is("replied_at", null);
    const { data: saved, error: saveError } = await update.select("id").maybeSingle();
    if (saveError || !saved) throw new Error("Another admin has just answered this message. Refresh to see it.");
    await markSupportSeen(db, [request.id]);
    if (!request.sender_email) return { emailed: false };
    const { supportReplyEmail } = await import("@/lib/email-templates");
    const { sendEmailOnce } = await import("@/lib/mailer.server");
    const email = await sendEmailOnce("support_reply", request.sender_email, supportReplyEmail({ senderName: request.sender_name, role: request.sender_role, category: request.category, orderId: request.order_number, message: request.description, reply: data.reply }), `support-reply:${request.id}:${repliedAt}`);
    return { emailed: email.sent };
  });

export const setSupportRequestClosed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), closed: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const db = await admin();
    const { data: request } = await db.from("support_requests").select("replied_at").eq("id", data.id).maybeSingle();
    const { data: saved, error } = await db.from("support_requests").update({ status: data.closed ? "closed" : request?.replied_at ? "answered" : "open" }).eq("id", data.id).select("id").maybeSingle();
    if (error || !saved) throw new Error("Could not update this message. Please try again.");
    if (data.closed) await markSupportSeen(db, [data.id]);
    return { ok: true };
  });

export const joinCanteenByCode = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ code: accessCodeSchema, accessToken: z.string().min(20).max(8192).optional() }).parse(input))
  .handler(async ({ data }) => {
    const userId = await getCustomerUserId(data.accessToken);
    const db = await admin();
    const { data: c } = await db
      .from("canteens")
      .select("id, name, university_name, visibility, is_active")
      .eq("code", data.code)
      .maybeSingle();
    if (!c || !c.is_active) throw new Error("This code isn't an approved HUNGRY Z canteen code.");
    if (c.visibility === "maintenance") throw new Error(MAINTENANCE_MESSAGE);
    await setCurrentCanteen(userId, c.id);
    return { name: c.name, university: c.university_name, visibility: c.visibility };
  });

export const listPublicCanteens = createServerFn({ method: "GET" })
  .handler(async () => {
    const db = await admin();
    const { data } = await db
      .from("canteens")
      .select("id, name, university_name, campus_location")
      .eq("visibility", "public")
      .eq("is_active", true)
      .order("university_name");
    return data ?? [];
  });

export const joinPublicCanteen = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), accessToken: z.string().min(20).max(8192).optional() }).parse(input))
  .handler(async ({ data }) => {
    const userId = await getCustomerUserId(data.accessToken);
    const db = await admin();
    const { data: c } = await db.from("canteens").select("id, visibility, is_active").eq("id", data.id).maybeSingle();
    if (c?.is_active && c.visibility === "maintenance") throw new Error(MAINTENANCE_MESSAGE);
    if (!c || !c.is_active || c.visibility !== "public") throw new Error("This canteen needs its code to join.");
    await setCurrentCanteen(userId, c.id);
    return { ok: true };
  });

export const getPaymentConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { razorpayKeys } = await import("@/lib/razorpay.server");
    const k = razorpayKeys();
    return { onlineEnabled: k.configured, testMode: k.testMode };
  });

const rzpId = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9]{6,40}$`));

/* ---------------- Subscriptions ---------------- */
/** Public: the prices on the website. */
export const getSubscriptionPlans = createServerFn({ method: "GET" }).handler(async () => {
  const { readPlans } = await import("@/lib/subscriptions.server");
  return readPlans();
});

export const getMySubscription = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { readSubscription } = await import("@/lib/subscriptions.server");
    return readSubscription(context.userId);
  });

export const startSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ plan: z.enum(["weekly", "monthly", "semester", "yearly"]), price: z.number().int().positive() }).parse(input))
  .handler(async ({ data, context }) => {
    const subscriptions = await import("@/lib/subscriptions.server");
    return subscriptions.startSubscription(context.userId, data.plan, data.price);
  });

/** Asks Razorpay what happened to a purchase, whatever the payment window reported. */
export const checkSubscriptionPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { ownSubscription, syncSubscription } = await import("@/lib/subscriptions.server");
    return syncSubscription(await ownSubscription(context.userId, { id: data.id }));
  });

/** A wrong checkout signature is either a forged payment or a wrong RAZORPAY_KEY_SECRET. */
async function refuseCheckoutSignature(): Promise<never> {
  const { raiseAlert } = await import("@/lib/alerts.server");
  await raiseAlert({ key: "checkout-signature", category: "payments", title: "Payments with a wrong signature refused", detail: "Someone may be trying to fake a payment, or RAZORPAY_KEY_SECRET in Vercel does not belong to RAZORPAY_KEY_ID.", emailAfter: 2 });
  throw new Error("We couldn't verify this payment. If money was debited, it will be confirmed automatically, or our team will refund it.");
}

export const verifySubscriptionPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ razorpayOrderId: rzpId("order"), razorpayPaymentId: rzpId("pay"), signature: z.string().regex(/^[a-f0-9]{64}$/i) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { ownSubscription, confirmSubscriptionPayment } = await import("@/lib/subscriptions.server");
    await ownSubscription(context.userId, { razorpayOrderId: data.razorpayOrderId });
    const { verifyCheckoutSignature } = await import("@/lib/razorpay-signature");
    const valid = await verifyCheckoutSignature({ orderId: data.razorpayOrderId, paymentId: data.razorpayPaymentId, signature: data.signature, secret: (process.env["RAZORPAY_KEY_SECRET"] ?? "").trim() });
    if (!valid) return refuseCheckoutSignature();
    const outcome = await confirmSubscriptionPayment(data.razorpayOrderId, data.razorpayPaymentId);
    if (!outcome) throw new Error("Subscription not found");
    return outcome;
  });

/* Admin: plans, rule, accounts */
const planSchema = z.object({ id: z.enum(["weekly", "monthly", "semester", "yearly"]), price: z.number().int().min(1).max(100_000), active: z.boolean() });

export const getBusinessOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }) }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { businessOverview } = await import("@/lib/business.server");
    return businessOverview(data.from, data.to);
  });

export const saveSubscriptionPlans = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ plans: z.array(planSchema).min(1).max(4).refine((p) => p.some((x) => x.active), "Keep at least one plan on sale.") }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { savePlans } = await import("@/lib/business.server");
    return savePlans(data.plans);
  });

export const setSubscriptionRequired = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ required: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { setRequired } = await import("@/lib/business.server");
    return setRequired(data.required);
  });

export const saveInvoiceDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      gstRegistered: z.boolean(), gstRate: z.number().min(0).max(40), gstin: z.string().trim().toUpperCase().regex(/^([0-9]{2}[A-Z0-9]{13})?$/, "Enter a 15-character GSTIN."),
      sellerName: z.string().trim().min(1).max(120), sellerAddress: z.string().trim().max(300),
    }).refine((v) => !v.gstRegistered || v.gstin, "Enter your GSTIN to add GST to invoices.").parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { saveInvoice } = await import("@/lib/business.server");
    return saveInvoice(data);
  });

const entryDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const addBusinessEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("expense"), category: z.enum(["hosting", "messaging", "marketing", "salaries", "legal", "taxes", "other"]), amount: z.number().int().min(1).max(100_000_000), note: z.string().trim().max(200), day: entryDay }),
      z.object({ kind: z.literal("settlement"), canteenId: z.string().uuid(), amount: z.number().int().min(1).max(100_000_000), reference: z.string().trim().min(4).max(60), day: entryDay }),
    ]).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { addEntry } = await import("@/lib/business.server");
    return addEntry(data, context.userId);
  });

export const deleteBusinessEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ kind: z.enum(["expense", "settlement"]), id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { deleteEntry } = await import("@/lib/business.server");
    return deleteEntry(data.kind, data.id);
  });

const linesSchema = z.array(z.object({ id: z.string().uuid(), qty: z.number().int().min(1).max(20) })).min(1).max(30);

/** Prices the cart from the database and checks the coupon. Nothing is reserved. */
async function priceCart(userId: string, rawLines: { id: string; qty: number }[], couponCode?: string | null) {
  const db = await admin();
  const { data: p } = await db.from("profiles").select("full_name, role, current_canteen_id").eq("id", userId).maybeSingle();
  if (!p?.current_canteen_id) throw new Error("Join a canteen first.");
  const { data: c } = await db.from("canteens").select("*").eq("id", p.current_canteen_id).maybeSingle();
  if (c?.is_active && c.visibility === "maintenance") throw new Error(MAINTENANCE_MESSAGE);
  if (!canAcceptOrders(c)) throw new Error("This canteen isn't accepting orders right now.");
  const lines = mergeLines(rawLines);
  if (lines.some((l) => l.qty > 20)) throw new Error("Each item can be ordered 1–20 times.");
  const { data: items } = await db
    .from("menu_items")
    .select("id, price, available, stock")
    .eq("canteen_id", c!.id)
    .in("id", lines.map((l) => l.id));
  const byId = new Map((items ?? []).map((i) => [i.id, i]));
  let subtotal = 0;
  for (const l of lines) {
    const it = byId.get(l.id);
    if (!it || !it.available) throw new Error("Some items are no longer available. Please review your cart.");
    if (it.stock != null && it.stock < l.qty) throw new Error("Some items just sold out. Please review your cart.");
    subtotal += it.price * l.qty;
  }
  let coupon: { id: string; code: string; description: string } | null = null;
  let discount = 0;
  let couponError: string | null = null;
  if (couponCode) {
    const { evaluateCouponFor } = await import("@/lib/coupons.server");
    const r = await evaluateCouponFor({ code: couponCode, userId, canteenId: c!.id, role: p.role, subtotal });
    if (r.result.ok && r.coupon) {
      coupon = { id: r.coupon.id, code: r.coupon.code, description: r.coupon.description };
      discount = r.result.discount;
    } else if (!r.result.ok) couponError = r.result.message;
  }
  return { profile: p, canteenId: c!.id, lines, subtotal, discount, total: subtotal - discount, coupon, couponError, parcelCharge: c!.parcel_charge ?? 0 };
}

export const quoteOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ lines: linesSchema, couponCode: couponCodeSchema.nullable().optional(), orderType: z.enum(ORDER_TYPES).optional().default("dine_in") }).parse(input))
  .handler(async ({ data, context }) => {
    const q = await priceCart(context.userId, data.lines, data.couponCode);
    const parcelCharge = data.orderType === "parcel" ? q.parcelCharge : 0;
    return {
      subtotal: q.subtotal,
      discount: q.discount,
      parcelCharge,
      total: q.total + parcelCharge,
      coupon: q.coupon ? { code: q.coupon.code, description: q.coupon.description } : null,
      couponError: q.couponError,
    };
  });

export const placeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        lines: linesSchema,
        orderType: z.enum(ORDER_TYPES),
        paymentMethod: z.enum(PAYMENT_METHODS),
        couponCode: couponCodeSchema.nullable().optional(),
        idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
        /** What the customer saw. The database refuses the order if the canteen has changed it since. */
        parcelCharge: z.number().int().min(0).max(200).optional().default(0),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    if (!isPaymentAllowed(data.orderType, data.paymentMethod)) throw new Error("Choose a valid payment method for this order.");
    const db = await admin();
    const { razorpayKeys } = await import("@/lib/razorpay.server");
    if (data.paymentMethod === "razorpay" && !razorpayKeys().configured)
      throw new Error("Online payment isn't available yet. Please choose Pay at Counter.");
    await db.rpc("hungry_expire_stale_orders", { p_minutes: 30 });

    // Same checkout submitted twice: return the original order instead of creating a new one.
    const { data: existing } = await db.from("orders").select("id,status,payment_status").eq("user_id", context.userId).eq("idempotency_key", data.idempotencyKey).maybeSingle();
    let orderId = existing?.id ?? null;
    // That order has ended without a payment, so "try again" means a new order.
    if (existing?.status === "cancelled" && ["unpaid", "pending", "failed"].includes(existing.payment_status)) {
      const { error } = await db.from("orders").update({ idempotency_key: null }).eq("id", existing.id).eq("status", "cancelled");
      if (error) throw new Error("Could not place order. Please try again.");
      orderId = null;
    }
    let created = false;

    if (!orderId) {
      const q = await priceCart(context.userId, data.lines, data.couponCode);
      if (data.couponCode && !q.coupon) throw new Error(q.couponError ?? "This coupon can't be used.");
      for (let attempt = 0; attempt < 3 && !orderId; attempt++) {
        const { data: rows, error } = await db.rpc("hungry_checkout_order", {
          p_user: context.userId,
          p_canteen: q.canteenId,
          p_customer_name: q.profile.full_name,
          p_lines: q.lines,
          p_order_type: data.orderType,
          p_payment_method: data.paymentMethod,
          p_expected_subtotal: q.subtotal,
          p_coupon_id: q.coupon?.id ?? null,
          p_discount: q.discount,
          p_idempotency_key: data.idempotencyKey,
          p_order_number: "HG-" + generateCanteenCode().slice(0, 6),
          p_pickup_code: newPickupCode(),
          p_expected_parcel_charge: data.orderType === "parcel" ? data.parcelCharge : 0,
        });
        if (error) {
          if (error.message.includes("orders_order_number_key")) continue; // rare number clash — retry
          throw new Error(friendlyOrderError(error.message) ?? "Could not place order. Please try again.");
        }
        const row = rows?.[0];
        if (!row) throw new Error("Could not place order. Please try again.");
        orderId = row.order_id;
        created = !row.already_existed;
      }
      if (!orderId) throw new Error("Could not place order. Please try again.");
    }

    const orders = await import("@/lib/orders.server");
    const order = await orders.getOrder(orderId);
    if (!order) throw new Error("Could not load your order.");

    if (order.payment_method === "razorpay" && order.status === "pending_payment") {
      try {
        const payment = await orders.checkoutParams(order);
        const email = await orders.sendPaymentPendingNotice(order.id);
        return { orderId: order.id, payment, emailSent: "skipped" in email ? undefined : email.sent };
      } catch (e) {
        console.error("[placeOrder] could not create Razorpay order", e instanceof Error ? e.message : e);
        if (created) await db.rpc("hungry_release_order", { p_order: order.id, p_payment_status: "failed" });
        throw new Error("We couldn't start the payment and nothing was charged. Please try again or choose Pay at Counter.");
      }
    }
    // A counter order is confirmed later, when the canteen has received the payment.
    if (order.status === "pending_payment") return { orderId: order.id, payment: null, emailSent: undefined };
    const email = await orders.sendOrderConfirmation(order.id);
    return { orderId: order.id, payment: null, emailSent: email.skipped ? undefined : email.sent && email.ownerSent !== false };
  });

async function ownOrder(userId: string, orderId: string) {
  const { getOrder } = await import("@/lib/orders.server");
  const o = await getOrder(orderId);
  if (!o || o.user_id !== userId) throw new Error("Order not found");
  return o;
}

/** Fetch a fresh order for a QR deep link, but never reveal another customer's order. */
export const getOwnOrderDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: order } = await db
      .from("orders")
      .select("id,user_id,order_number,pickup_code,customer_name,lines,subtotal,discount,parcel_charge,total,coupon_code,payment,payment_method,payment_status,payment_due_at,cancel_reason,order_type,created_at,prep_minutes,counter,status,canteen_id,bill_print_confirmed_at,bill_print_thank_you_seen_at,completion_workflow,food_received_confirmed_at,collection_thank_you_seen_at,paid_at,preparing_started_at,prep_delay_minutes,ready_at,collect_by,counter_parts,collection_mode")
      .eq("id", data.orderId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!order) throw new Error("Order not found or unavailable.");
    const { data: canteen } = await db.from("canteens").select("name").eq("id", order.canteen_id).maybeSingle();
    return { order: { ...order, canteen_name: canteen?.name ?? "Canteen" } };
  });

async function checkPayment(order: Awaited<ReturnType<typeof ownOrder>>) {
  const { settleOrderPayment } = await import("@/lib/orders.server");
  try {
    return await settleOrderPayment(order);
  } catch (e) {
    console.error("[checkPayment]", e instanceof Error ? e.message : e);
    throw new Error("We couldn't check this payment with Razorpay yet. Please try again in a moment.");
  }
}

export const resumePayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const o = await ownOrder(context.userId, data.orderId);
    // Never open a second payment for an order Razorpay has already been paid for.
    const { state } = await checkPayment(o);
    if (state !== "unpaid") return { state, payment: null };
    if (o.status !== "pending_payment") throw new Error("This order doesn't need payment.");
    const { checkoutParams } = await import("@/lib/orders.server");
    return { state, payment: await checkoutParams(o) };
  });

/** Lets the customer's app find out what happened to a payment without relying on Razorpay's window. */
export const checkOrderPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => checkPayment(await ownOrder(context.userId, data.orderId)));

export const verifyRazorpayPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ razorpayOrderId: rzpId("order"), razorpayPaymentId: rzpId("pay"), signature: z.string().regex(/^[a-f0-9]{64}$/i) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: o } = await db.from("orders").select("id, user_id").eq("razorpay_order_id", data.razorpayOrderId).maybeSingle();
    if (!o || o.user_id !== context.userId) throw new Error("Order not found");
    const { verifyCheckoutSignature } = await import("@/lib/razorpay-signature");
    const valid = await verifyCheckoutSignature({
      orderId: data.razorpayOrderId,
      paymentId: data.razorpayPaymentId,
      signature: data.signature,
      secret: (process.env["RAZORPAY_KEY_SECRET"] ?? "").trim(),
    });
    if (!valid) return refuseCheckoutSignature();
    const { confirmOnlinePayment } = await import("@/lib/orders.server");
    return confirmOnlinePayment({ razorpayOrderId: data.razorpayOrderId, razorpayPaymentId: data.razorpayPaymentId, signatureVerified: true });
  });

export const reportPaymentFailure = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ razorpayOrderId: rzpId("order"), razorpayPaymentId: rzpId("pay") }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: o } = await db.from("orders").select("id, user_id").eq("razorpay_order_id", data.razorpayOrderId).maybeSingle();
    if (!o || o.user_id !== context.userId) throw new Error("Order not found");
    const { recordFailedPayment } = await import("@/lib/orders.server");
    // Razorpay is asked directly; the browser's failure report is only a hint.
    const r = await recordFailedPayment(data);
    const notificationsSent = "notificationsSent" in r ? r.notificationsSent : "emailSent" in r ? r.emailSent : undefined;
    return { state: r.state, notificationsSent, ...("failureReason" in r ? { failureReason: r.failureReason } : {}) };
  });

export const cancelPendingOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const o = await ownOrder(context.userId, data.orderId);
    if (o.status !== "pending_payment") throw new Error("Only unpaid orders can be cancelled here.");
    if (o.payment_method === "counter") {
      const { data: cancelled, error } = await (await admin()).rpc("hungry_cancel_counter_order", { p_order: o.id, p_reason: "customer" });
      if (error || !cancelled) throw new Error("This order has just been updated. Please check its status.");
      return { ok: true, notificationsSent: true };
    }
    const { state } = await checkPayment(o);
    if (state !== "unpaid" && state !== "cancelled") throw new Error("Your payment was received, so this order can't be cancelled here.");
    const db = await admin();
    if (state === "unpaid") {
      const { data: cancelled, error } = await db.rpc("hungry_cancel_unpaid_order", { p_order: o.id, p_expired: false });
      if (error || !cancelled) throw new Error("This order has just been updated. Please check its status.");
    }
    const { sendOrderStatusUpdate } = await import("@/lib/orders.server");
    const notifications = await sendOrderStatusUpdate(o.id, "cancelled");
    return { ok: true, notificationsSent: notifications.sent };
  });

/* ---------------- Canteen owners ---------------- */
export const ownerUpdateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      orderId: z.string().uuid(),
      status: z.enum(["cancelled", "uncollected"]),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const db = await admin();
    const orders = await import("@/lib/orders.server");
    const o = await orders.getOrder(data.orderId);
    if (!o) throw new Error("Order not found");
    const { data: c } = await db.from("canteens").select("owner_user_id, name").eq("id", o.canteen_id).maybeSingle();
    if (!c || c.owner_user_id !== context.userId) throw new Error("Forbidden");
    if (!canOwnerMove(o.status, data.status)) throw new Error("That status change isn't allowed.");

    if (data.status === "cancelled") {
      if (isPaymentLocked(o)) throw new Error("This order is paid, so it can't be cancelled. For an exceptional refund, contact official@flamesone.com.");
      if (o.status === "pending_payment" && o.payment_method !== "counter") throw new Error("That status change isn't allowed.");
      const { data: released, error: releaseError } = o.status === "pending_payment"
        ? await db.rpc("hungry_cancel_counter_order", { p_order: o.id, p_reason: "canteen" })
        : await db.rpc("hungry_release_order", { p_order: o.id });
      if (releaseError || released !== true) throw new Error("This order changed before it could be cancelled. Refresh and try again.");
      const notifications = await orders.sendOrderStatusUpdate(o.id, "cancelled");
      return { ok: true, notificationsSent: notifications.sent };
    }
    {
      const { error } = await db.rpc("hungry_mark_order_uncollected", { p_order: o.id, p_owner: context.userId });
      if (error?.message.includes("canteen_still_open")) throw new Error("You can mark this order uncollected after your canteen closes.");
      if (error) throw new Error("This order was just updated. Refresh and try again.");
      const notifications = await orders.sendOrderStatusUpdate(o.id, "uncollected");
      return { ok: true, notificationsSent: notifications.sent };
    }
  });

/** The food was handed over: checks the pickup code and completes the order, once. The customer is told only by the first call. */
export const ownerCompleteOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid(), pickupCode: z.string().trim().max(12), /** Only for an order that is collected at each counter. */ counters: z.array(z.string().max(60)).max(30).optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const orders = await import("@/lib/orders.server");
    const o = await orders.getOrder(data.orderId);
    if (!o) throw new Error("Order not found");
    const { data: c } = await db.from("canteens").select("owner_user_id").eq("id", o.canteen_id).maybeSingle();
    if (!c || c.owner_user_id !== context.userId) throw new Error("Forbidden");
    const problem = completionProblem(o, data.pickupCode);
    if (problem === "done") return { alreadyDone: true, left: [] };
    if (problem) throw new Error(problem);
    if (eachCounter(o as unknown as { counter_parts?: unknown; collection_mode?: string })) {
      const { data: result, error } = await (db as unknown as SupabaseClient).rpc("hungry_owner_hand_over", { p_order: o.id, p_owner: context.userId, p_pickup_code: data.pickupCode, p_counters: data.counters ?? [] });
      if (error) throw new Error(friendlyOrderError(error.message) ?? "Could not complete this order. Please try again.");
      if (result === "partly") return { alreadyDone: false, left: openCounters((await orders.getOrder(o.id)) as unknown as { counter_parts?: unknown }, "collected_at") };
      if (result === "done") return { alreadyDone: true, left: [] };
      try { await orders.sendOrderStatusUpdate(o.id, "collected"); }
      catch (e) { console.error("[ownerCompleteOrder] email", e instanceof Error ? e.message : e); }
      return { alreadyDone: false, left: [] };
    }
    const { data: updated } = await db.from("orders").update({ status: "collected", completion_workflow: "manual" }).eq("id", o.id).eq("status", "ready").eq("payment_status", "paid").select("id").maybeSingle();
    if (!updated) {
      // Staff, or a second tap, was a moment faster.
      if ((await orders.getOrder(o.id))?.status === "collected") return { alreadyDone: true, left: [] };
      throw new Error("This order was just updated. Refresh and try again.");
    }
    // The order is complete. A mail problem must never look like a failed hand-over.
    try { await orders.sendOrderStatusUpdate(o.id, "collected"); }
    catch (e) { console.error("[ownerCompleteOrder] email", e instanceof Error ? e.message : e); }
    return { alreadyDone: false, left: [] };
  });

/** The canteen received the money at the counter. The database starts the countdown, tells the customer and does this only once. */
export const ownerConfirmCounterPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: result, error } = await db.rpc("hungry_confirm_counter_payment", { p_order: data.orderId, p_owner: context.userId, p_pickup_code: newPickupCode() });
    if (error) throw new Error(friendlyOrderError(error.message) ?? "Could not confirm this payment. Please try again.");
    if (result === "paid") {
      // The payment is saved. A mail problem must never look like a payment problem.
      try { await (await import("@/lib/orders.server")).sendOrderConfirmation(data.orderId); }
      catch (e) { console.error("[ownerConfirmCounterPayment] email", e instanceof Error ? e.message : e); }
    }
    return { alreadyPaid: result === "already_paid" };
  });

/**
 * The money of a counter order arrived, but nobody confirmed it in time. For 30 minutes the order can go on, once. When the food
 * can't be made, the canteen records the payment and its refund request together (refund: true).
 */
export const ownerRecoverPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid(), refund: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await ((await admin()) as unknown as SupabaseClient).rpc("hungry_recover_counter_order", { p_order: data.orderId, p_owner: context.userId, p_actor: context.userId, p_pickup_code: newPickupCode(), p_refund: data.refund });
    if (error) throw new Error(friendlyOrderError(error.message) ?? "Could not save this payment. Please try again.");
    await (await import("@/lib/orders.server")).afterRecovery(data.orderId, result as Recovery);
    return { result: result as Recovery };
  });

/** The food is ready. The customer is told once, and only now. */
export const ownerMarkReady = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = (await admin()) as unknown as SupabaseClient;
    const { data: changed, error } = await db.rpc("hungry_mark_order_ready", { p_order: data.orderId, p_owner: context.userId });
    if (error) throw new Error(friendlyOrderError(error.message) ?? "Could not mark this order as ready. Please try again.");
    if (changed) await tellReady(data.orderId);
    return { ok: true };
  });
/** Ready was tapped by mistake. Possible only for a moment; the customer is told that the food is not ready yet. */
export const ownerUndoReady = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await ((await admin()) as unknown as SupabaseClient).rpc("hungry_undo_ready", { p_order: data.orderId, p_owner: context.userId });
    if (error) throw new Error(friendlyOrderError(error.message) ?? "Could not undo this. Please try again.");
    return { ok: true };
  });
async function tellReady(orderId: string) {
  // The order is ready and the app has told the customer. A mail problem must never look like an order problem.
  try { await (await import("@/lib/orders.server")).sendOrderStatusUpdate(orderId, "ready"); }
  catch (e) { console.error("[ready] email", e instanceof Error ? e.message : e); }
}

/** A paid order the canteen can't make: it ends, the finished dishes are sold out and an admin is asked to approve the refund. */
export const ownerCannotMakeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid(), soldOut: z.array(z.string().uuid()).max(30) }).parse(input))
  .handler(async ({ data, context }) => {
    const { cannotMakeOrder } = await import("@/lib/refunds.server");
    await cannotMakeOrder(data.orderId, context.userId, data.soldOut);
    return { ok: true };
  });

/** The money of an approved counter refund was given back. The database checks that this is the canteen's owner or an admin. */
export const confirmCounterRefund = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { finishCounterRefund } = await import("@/lib/refunds.server");
    await finishCounterRefund(data.orderId, context.userId);
    return { ok: true };
  });

/** Adds minutes to an order while its food time is still running, and tells the customer once. */
export const ownerDelayOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid(), minutes: z.union([z.literal(5), z.literal(10), z.literal(15)]) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: total, error } = await (db.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: number | null; error: { message: string } | null }>)("hungry_delay_order", { p_order: data.orderId, p_owner: context.userId, p_minutes: data.minutes });
    if (error) {
      if (error.message.includes("not_preparing")) throw new Error("Only approved orders that are being prepared can be delayed.");
      if (error.message.includes("time_over")) throw new Error("Time can only be added before the food time ends.");
      if (error.message.includes("delay_limit")) throw new Error("This order has already been delayed by the maximum of 60 minutes.");
      if (error.message.includes("not_canteen_owner")) throw new Error("Forbidden");
      throw new Error("Could not add the delay. Please try again.");
    }
    return { ok: true, delayMinutes: total ?? 0 };
  });

/**
 * Does at once what the database jobs do by themselves: reminds the canteen of orders whose estimate is over, cancels
 * paid orders that nobody marked Ready 10 minutes later, and cancels counter orders that were not paid in time. Safe to call
 * repeatedly from any signed-in user: it only touches orders whose time is really up.
 */
export const syncDueOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const db = await admin();
    const run = db.rpc.bind(db) as unknown as (fn: string) => Promise<{ data: number | null; error: { message: string } | null }>;
    const [{ data, error }, overdue] = await Promise.all([run("hungry_mark_due_orders_ready"), run("hungry_cancel_overdue_counter_orders")]);
    if (overdue.error) console.error("[syncDueOrders]", overdue.error.message);
    if (error) return { ok: false, updated: 0 };
    return { ok: true, updated: (data ?? 0) + (overdue.data ?? 0) };
  });

export const ownerRecordConfirmedBillPrint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid(), paperWidth: z.enum(["auto", "58", "80"]) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: result, error } = await db.rpc("hungry_confirm_order_bill_print", {
      p_order_id: data.orderId,
      p_owner_user_id: context.userId,
      p_paper_width: data.paperWidth,
    });
    if (error) {
      if (error.message.includes("PRINT:not_canteen_owner")) throw new Error("You cannot confirm a print for this order.");
      if (error.message.includes("PRINT:cancelled_order")) throw new Error("Cancelled orders cannot be printed as customer bills.");
      throw new Error("The print confirmation could not be saved.");
    }
    const confirmation = Array.isArray(result) ? result[0] : result;
    if (!confirmation) throw new Error("The print confirmation could not be saved.");
    return { ok: true, alreadyConfirmed: confirmation.already_confirmed as boolean, confirmedAt: confirmation.confirmed_at as string };
  });

export const acknowledgeBillPrintThankYou = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: acknowledged, error } = await db.rpc("hungry_acknowledge_bill_print_thank_you", {
      p_order_id: data.orderId,
      p_customer_user_id: context.userId,
    });
    if (error) {
      if (error.message.includes("PRINT:not_order_customer")) throw new Error("You cannot dismiss another customer's message.");
      throw new Error("Could not save the thank-you popup status.");
    }
    return { acknowledged: Boolean(acknowledged) };
  });

export const acknowledgeCollectedOrderThankYou = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: acknowledged, error } = await db.rpc("hungry_acknowledge_collected_order_thank_you", {
      p_order_id: data.orderId,
      p_customer_user_id: context.userId,
    });
    if (error) throw new Error("Could not save the thank-you popup status.");
    return { acknowledged: acknowledged === true };
  });

export const confirmOwnPrintedOrderFoodReceived = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = await admin();
    const { data: result, error } = await db.rpc("hungry_confirm_printed_order_food_received", {
      p_order_id: data.orderId,
      p_customer_user_id: context.userId,
    });
    if (error) {
      if (error.message.includes("RECEIPT:not_order_customer")) throw new Error("You can only confirm receipt for your own order.");
      if (error.message.includes("RECEIPT:bill_not_printed")) throw new Error("This order has no confirmed printed bill.");
      if (error.message.includes("RECEIPT:order_cancelled")) throw new Error("A cancelled order cannot be confirmed as received.");
      throw new Error("Could not save your food-received confirmation. Please try again.");
    }
    const confirmation = Array.isArray(result) ? result[0] : result;
    if (!confirmation) throw new Error("Could not save your food-received confirmation. Please try again.");
    return { confirmedAt: confirmation.confirmed_at as string, alreadyConfirmed: confirmation.already_confirmed as boolean };
  });
