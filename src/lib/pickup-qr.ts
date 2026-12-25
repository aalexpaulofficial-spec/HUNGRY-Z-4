/** The QR on a customer's pickup card. It holds only what the customer would otherwise say at the counter. */
export const pickupQrText = (orderId: string, pickupCode: string) => `hungryz:${orderId}:${pickupCode}`;

const PICKUP_QR = /^hungryz:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{4,12})$/i;
/** Null for any other QR code, for example a UPI one. */
export function readPickupQr(text: string): { orderId: string; pickupCode: string } | null {
  const match = PICKUP_QR.exec(text.trim());
  return match ? { orderId: match[1]!.toLowerCase(), pickupCode: match[2]! } : null;
}

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorClass = { new (options: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };
/** The browser's own QR reader (Chrome on Android). Null where there is none: staff then type the code. */
export async function qrDetector(): Promise<Detector | null> {
  const Reader = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!Reader || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  try {
    if (Reader.getSupportedFormats && !(await Reader.getSupportedFormats()).includes("qr_code")) return null;
    return new Reader({ formats: ["qr_code"] });
  } catch { return null; }
}
