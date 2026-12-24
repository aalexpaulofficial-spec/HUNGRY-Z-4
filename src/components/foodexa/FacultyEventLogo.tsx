export type EventLogoCrop = { zoom: number; x: number; y: number };

const FRAME = 16 / 10;
/** Large enough for every screen, without making a phone upload a full camera picture. */
const MAX_WIDTH = 1600;

export function EventLogoImage({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return <div className={`relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-border bg-ink-soft ${className}`}>
    <img src={src} alt={alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
  </div>;
}

/** Which part of a picture the 16:10 frame shows. The preview and the saved file both use this, so they always agree. */
export function cropArea(width: number, height: number, crop: EventLogoCrop) {
  const wide = width / height > FRAME;
  const w = (wide ? height * FRAME : width) / crop.zoom;
  const h = (wide ? height : width / FRAME) / crop.zoom;
  return { x: (width - w) * crop.x, y: (height - h) * crop.y, w, h };
}

export async function createCroppedEventLogoFile(file: File, crop: EventLogoCrop) {
  const bitmap = await createImageBitmap(file);
  const area = cropArea(bitmap.width, bitmap.height, crop);
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(MAX_WIDTH, Math.round(area.w));
  canvas.height = Math.round(canvas.width / FRAME);
  const context = canvas.getContext("2d");
  if (!context) { bitmap.close(); throw new Error("Could not prepare the picture."); }
  // A see-through picture keeps its transparency only as PNG or WebP.
  const type = file.type === "image/png" || file.type === "image/webp" ? file.type : "image/jpeg";
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, area.x, area.y, area.w, area.h, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Could not prepare the picture.")), type, 0.92));
  // A browser that cannot write a type answers with PNG, so the file says what it really is.
  return new File([blob], file.name, { type: blob.type || type, lastModified: file.lastModified });
}
