// One-time copy of every file in the 4 Supabase Storage buckets to ImageKit (originals, no
// re-encoding), recorded in public.media_assets with legacy_bucket/legacy_path so the database
// columns can then be rewritten. Supabase Storage is only READ — nothing is deleted there.
// Idempotent: files already copied (same legacy bucket + path) are skipped.
//
// Needs (in your own local env file, never committed): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// IMAGEKIT_PRIVATE_KEY, VITE_IMAGEKIT_URL_ENDPOINT, DATABASE_URL (Neon target, after the data restore).
//   Dry run: bun --env-file=.env.migration.local scripts/migration/copy-storage-to-imagekit.ts
//   Copy:    bun --env-file=.env.migration.local scripts/migration/copy-storage-to-imagekit.ts --apply
import { uploadMedia, type MediaKind } from "../../src/integrations/imagekit/media.server";
import { withService } from "../../src/integrations/neon/db.server";

const apply = process.argv.includes("--apply");
const base = process.env["SUPABASE_URL"]?.replace(/\/$/, "");
const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
if (!base || !key) { console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (read-only use)."); process.exit(1); }
const headers = { Authorization: `Bearer ${key}`, apikey: key };
const SYSTEM_USER = "00000000-0000-4000-8000-000000000000";
const BUCKETS: Record<string, MediaKind> = {
  "canteen-menu-images": "menu",
  "canteen-home-banners": "banner",
  "faculty-event-logos": "event-logo",
  "canteen-registration-documents": "document",
};

async function list(bucket: string, prefix = ""): Promise<{ path: string; type: string; size: number }[]> {
  const out: { path: string; type: string; size: number }[] = [];
  for (let offset = 0; ; offset += 100) {
    const res = await fetch(`${base}/storage/v1/object/list/${bucket}`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ prefix, limit: 100, offset }) });
    if (!res.ok) throw new Error(`list ${bucket}/${prefix} → ${res.status}`);
    const items = (await res.json()) as { name: string; id: string | null; metadata?: { mimetype?: string; size?: number } }[];
    for (const item of items) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) out.push(...(await list(bucket, path))); // folder
      else out.push({ path, type: item.metadata?.mimetype ?? "application/octet-stream", size: item.metadata?.size ?? 0 });
    }
    if (items.length < 100) return out;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const report: Record<string, { found: number; copied: number; skipped: number; failed: number }> = {};
for (const [bucket, kind] of Object.entries(BUCKETS)) {
  const files = await list(bucket);
  const stats = (report[bucket] = { found: files.length, copied: 0, skipped: 0, failed: 0 });
  for (const file of files) {
    const done = await withService((db) => db.query("select 1 from public.media_assets where legacy_bucket = $1 and legacy_path = $2", [bucket, file.path]));
    if (done.rowCount) { stats.skipped++; continue; }
    if (!apply) continue;
    try {
      const res = await fetch(`${base}/storage/v1/object/${bucket}/${file.path.split("/").map(encodeURIComponent).join("/")}`, { headers });
      if (!res.ok) throw new Error(`download ${res.status}`);
      const firstFolder = file.path.split("/")[0] ?? "";
      await uploadMedia({
        kind,
        bytes: new Uint8Array(await res.arrayBuffer()),
        contentType: res.headers.get("content-type")?.split(";")[0] ?? file.type,
        fileName: file.path.split("/").pop() ?? "file",
        uploadedBy: SYSTEM_USER,
        canteenId: UUID.test(firstFolder) ? firstFolder : null,
        legacy: { bucket, path: file.path },
      });
      stats.copied++;
    } catch (error) {
      stats.failed++;
      console.error("failed", bucket, file.path, error instanceof Error ? error.message : error);
    }
  }
}
console.log(apply ? "COPY DONE" : "DRY RUN (nothing copied). Re-run with --apply.", report);
process.exit(0);
