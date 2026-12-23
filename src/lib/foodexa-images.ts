import indian from "@/assets/food-indian.jpg";

/** Decorative picture for banners and events that have no picture of their own. Never used for a dish. */
export const decorativeFoodImage: string = indian;

/**
 * The dish photo uploaded by the canteen owner, or a preview of the file they just picked (blob:).
 * Returns undefined when there is no photo, so screens show a plain icon and never a stock picture.
 */
export function foodImage(image?: string | null): string | undefined {
  return image && /^(https?:\/\/|blob:)/i.test(image) ? image : undefined;
}
