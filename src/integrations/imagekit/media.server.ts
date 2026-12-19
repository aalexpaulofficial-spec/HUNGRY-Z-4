// Server-only ImageKit media service for HUNGRY Z (replacement for Supabase Storage).
// IMAGEKIT_PRIVATE_KEY never leaves the server. Callers MUST authorize the user first
// (verified Clerk session → HUNGRY Z user → role/canteen ownership checked on Neon).
//
// Folders mirror the old Supabase buckets:
//   menu        canteen-menu-images            public, optimized delivery
//   banner      canteen-home-banners           public, optimized delivery
//   event-logo  faculty-event-logos            public, optimized delivery
//   avatar      (new) profile pictures         public, optimized delivery
//   document    canteen-registration-documents PRIVATE — only signed, expiring URLs
// The HUNGRY Z logos in /public are NOT moved or re-encoded.
import ImageKit, { toFile } from "@imagekit/nodejs";
import { withService } from "@/integrations/neon/db.server";

export type MediaKind = "menu" | "banner" | "event-logo" | "avatar" | "document";

const FOLDERS: Record<MediaKind, string> = {
  menu: "/hungry-z/menu",
  banner: "/hungry-z/banners",
  "event-logo": "/hungry-z/event-logos",
  avatar: "/hungry-z/avatars",
  document: "/hungry-z/private/registration-documents",
};
const PRIVATE_KINDS = new Set<MediaKind>(["document"]);
const MAX_BYTES: Record<MediaKind, number> = { menu: 5_000_000, banner: 8_000_000, "event-logo": 3_000_000, avatar: 3_000_000, document: 10_000_000 };
const ALLOWED_TYPES: Record<MediaKind, string[]> = {
  menu: ["image/jpeg", "image/png", "image/webp", "image/avif"],
  banner: ["image/jpeg", "image/png", "image/webp", "image/avif"],
  "event-logo": ["image/jpeg", "image/png", "image/webp", "image/svg+xml"],
  avatar: ["image/jpeg", "image/png", "image/webp"],
  document: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
};

let client: ImageKit | null = null;
function imagekit(): ImageKit {
  const privateKey = process.env["IMAGEKIT_PRIVATE_KEY"];
  if (!privateKey) throw new Error("IMAGEKIT_PRIVATE_KEY is not configured on the server.");
  client ??= new ImageKit({ privateKey });
  return client;
}
function urlEndpoint(): string {
  const endpoint = process.env["IMAGEKIT_URL_ENDPOINT"] ?? process.env["VITE_IMAGEKIT_URL_ENDPOINT"];
  if (!endpoint) throw new Error("IMAGEKIT_URL_ENDPOINT is not configured.");
  return endpoint.replace(/\/$/, "");
}

export function imagekitConfigured(): boolean {
  return Boolean(process.env["IMAGEKIT_PRIVATE_KEY"] && (process.env["IMAGEKIT_URL_ENDPOINT"] ?? process.env["VITE_IMAGEKIT_URL_ENDPOINT"]));
}

export type StoredMedia = { fileId: string; filePath: string; url: string; kind: MediaKind };

/** Validates and uploads one file, then records it in public.media_assets on Neon. */
export async function uploadMedia(input: {
  kind: MediaKind;
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
  uploadedBy: string; // HUNGRY Z user UUID (already authorized by the caller)
  canteenId?: string | null;
  legacy?: { bucket: string; path: string };
}): Promise<StoredMedia> {
  if (!ALLOWED_TYPES[input.kind].includes(input.contentType)) throw new Error("This file type is not allowed here.");
  if (input.canteenId && !/^[0-9a-f-]{36}$/i.test(input.canteenId)) throw new Error("Invalid canteen id.");
  if (input.bytes.byteLength === 0 || input.bytes.byteLength > MAX_BYTES[input.kind]) throw new Error("This file is empty or too large.");
  const safeName = input.fileName.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "file";
  const uploaded = await imagekit().files.upload({
    file: await toFile(input.bytes, safeName, { type: input.contentType }),
    fileName: safeName,
    folder: input.canteenId ? `${FOLDERS[input.kind]}/${input.canteenId}` : FOLDERS[input.kind],
    useUniqueFileName: true,
    isPrivateFile: PRIVATE_KINDS.has(input.kind),
    tags: ["hungry-z", input.kind],
  });
  if (!uploaded.fileId || !uploaded.filePath) throw new Error("ImageKit did not return a file id.");
  const media: StoredMedia = { fileId: uploaded.fileId, filePath: uploaded.filePath, url: uploaded.url ?? `${urlEndpoint()}${uploaded.filePath}`, kind: input.kind };
  await withService((db) => db.query(
    `insert into public.media_assets (file_id, file_path, url, kind, is_private, uploaded_by, canteen_id, content_type, size_bytes, legacy_bucket, legacy_path)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [media.fileId, media.filePath, media.url, input.kind, PRIVATE_KINDS.has(input.kind), input.uploadedBy, input.canteenId ?? null, input.contentType, input.bytes.byteLength, input.legacy?.bucket ?? null, input.legacy?.path ?? null],
  ));
  return media;
}

/** Deletes a file from ImageKit and marks its record deleted. Caller must authorize first. */
export async function deleteMedia(fileId: string): Promise<void> {
  await imagekit().files.delete(fileId);
  await withService((db) => db.query("update public.media_assets set deleted_at = now() where file_id = $1", [fileId]));
}

/**
 * Optimized delivery URL: automatic WebP/AVIF, quality 80, resized to the requested width.
 * Private files (documents) always get a signed URL that expires (default 10 minutes).
 */
export function mediaUrl(filePath: string, options: { width?: number; height?: number; quality?: number; private?: boolean; expiresIn?: number } = {}): string {
  const transformation = [{ ...(options.width ? { width: options.width } : {}), ...(options.height ? { height: options.height } : {}), quality: options.quality ?? 80, format: "auto" as const }];
  return imagekit().helper.buildSrc({
    urlEndpoint: urlEndpoint(),
    src: filePath,
    transformation,
    ...(options.private ? { signed: true, expiresIn: options.expiresIn ?? 600 } : {}),
  });
}

/** Responsive srcset for <img srcSet> (mobile → desktop widths). */
export function mediaSrcSet(filePath: string, widths: number[] = [320, 480, 640, 960, 1280]): string {
  return widths.map((width) => `${mediaUrl(filePath, { width })} ${width}w`).join(", ");
}

/** Short-lived parameters for direct browser uploads (only after the server authorized the user). */
export function uploadAuthParameters(): { token: string; expire: number; signature: string; publicKey: string } {
  const publicKey = process.env["IMAGEKIT_PUBLIC_KEY"] ?? process.env["VITE_IMAGEKIT_PUBLIC_KEY"] ?? "";
  const params = imagekit().helper.getAuthenticationParameters();
  return { ...params, publicKey };
}
