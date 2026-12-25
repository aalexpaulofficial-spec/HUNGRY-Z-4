import { describe, expect, it } from "vitest";
import { pickupQrText, qrDetector, readPickupQr } from "@/lib/pickup-qr";

const id = "218f6938-a887-4f9c-9bf4-34f04e8084fb";
describe("the pickup QR", () => {
  it("gives the scanner the order and its code", () => {
    expect(readPickupQr(pickupQrText(id, "4821"))).toEqual({ orderId: id, pickupCode: "4821" });
  });
  it("ignores every other QR code", () => {
    for (const text of ["", "upi://pay?pa=shop@bank", `https://www.hungryz.in/app?orderId=${id}`, `hungryz:${id}:`, "hungryz:HG-1:4821", `x hungryz:${id}:4821`]) expect(readPickupQr(text), text).toBeNull();
  });
  it("is not offered where the browser can't scan", async () => { expect(await qrDetector()).toBeNull(); });
});
