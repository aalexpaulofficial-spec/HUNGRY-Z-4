/** Sharp on every phone and laptop, at a small part of a camera picture's size. */
const LONGEST_SIDE = 1280;
const SMALL_ENOUGH = 150 * 1024;

const encode = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86));

/**
 * The same picture, uncropped and unchanged, made lighter so menus open quickly on slow mobile data.
 * If the browser cannot do it, or the result is not smaller, the original file is returned.
 */
export async function smallerPhoto(file: File): Promise<File> {
  if (file.size <= SMALL_ENOUGH) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) { bitmap.close(); return file; }
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    let blob = await encode(canvas, "image/webp");
    // Some iPhones cannot write WebP and answer with PNG. A camera JPEG then stays a JPEG.
    if (blob?.type !== "image/webp" && file.type === "image/jpeg") blob = await encode(canvas, "image/jpeg");
    if (!blob || !["image/webp", "image/jpeg", "image/png"].includes(blob.type) || blob.size >= file.size) return file;
    return new File([blob], file.name, { type: blob.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}
