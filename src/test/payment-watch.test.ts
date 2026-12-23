import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchPayment, type PaymentCheck } from "@/lib/payment-watch";
import { closeRazorpay, openRazorpay } from "@/lib/razorpay-checkout";
import { foodImage } from "@/lib/foodexa-images";

let visibility = "visible";
const setVisible = (value: "visible" | "hidden") => { visibility = value; document.dispatchEvent(new Event("visibilitychange")); };
const view = () => document.querySelector<HTMLElement>(".rd-paywatch")?.dataset["view"] ?? null;
const press = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === label)!.click();

let answer: PaymentCheck | Error;
const setup = (expiresIn?: number) => {
  const check = vi.fn(async () => { if (answer instanceof Error) throw answer; return answer; });
  const onResolved = vi.fn();
  const onLeave = vi.fn();
  return { check, onResolved, onLeave, watch: watchPayment({ check, onResolved, onLeave, expiresIn }) };
};

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  answer = { state: "unpaid" };
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

describe("payment watch", () => {
  it("covers a dead checkout on return from the UPI app and resolves without it", async () => {
    const { onResolved } = setup();
    setVisible("hidden");
    answer = { state: "unpaid", attempt: { status: "created", method: "upi" } };
    document.body.insertAdjacentHTML("beforeend", '<div class="razorpay-container"></div>');
    setVisible("visible");
    expect(view()).toBe("checking");
    expect(document.body.lastElementChild?.className).toBe("rd-paywatch");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(view()).toBe("checking");
    answer = { state: "paid" };
    await vi.advanceTimersByTimeAsync(2_500);
    expect(onResolved).toHaveBeenCalledExactlyOnceWith({ state: "paid" });
    expect(view()).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onResolved).toHaveBeenCalledOnce();
  });

  it("gives the card window straight back so an OTP can be typed", async () => {
    setup();
    setVisible("hidden");
    answer = { state: "unpaid", attempt: { status: "created", method: "card" } };
    setVisible("visible");
    await vi.advanceTimersByTimeAsync(50);
    expect(view()).toBe("hint");
  });

  it("asks for the final answer the moment the time to pay is over", async () => {
    const { onResolved, check } = setup(42);
    await vi.advanceTimersByTimeAsync(41_900);
    expect(onResolved).not.toHaveBeenCalled();
    answer = { state: "cancelled" };
    check.mockClear();
    await vi.advanceTimersByTimeAsync(500);
    expect(check).toHaveBeenCalledOnce();
    expect(onResolved).toHaveBeenCalledExactlyOnceWith({ state: "cancelled" });
    expect(view()).toBeNull();
  });

  it("notices a payment while the window stays open", async () => {
    const { onResolved } = setup();
    answer = { state: "paid" };
    await vi.advanceTimersByTimeAsync(10_500);
    expect(onResolved).toHaveBeenCalledOnce();
  });

  it("keeps asking through lost connections and never says unpaid is paid", async () => {
    const { onResolved, onLeave } = setup();
    answer = new Error("offline");
    setVisible("hidden");
    setVisible("visible");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(view()).toBe("unpaid");
    expect(document.body.textContent).toContain("don't pay again");
    answer = { state: "paid" };
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(10);
    expect(onResolved).toHaveBeenCalledOnce();
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("lets the customer leave a blank window with no payment", async () => {
    const { onLeave, onResolved } = setup();
    await vi.advanceTimersByTimeAsync(46_000);
    press("Paid already? Check payment");
    await vi.advanceTimersByTimeAsync(9_000);
    expect(view()).toBe("unpaid");
    press("View my order");
    expect(onLeave).toHaveBeenCalledOnce();
    expect(onResolved).not.toHaveBeenCalled();
    expect(view()).toBeNull();
  });
});

describe("closing Razorpay", () => {
  it("removes a crashed window and restores the page", async () => {
    document.head.innerHTML = '<meta name="viewport" content="ours">';
    window.Razorpay = class {
      open() {
        document.body.insertAdjacentHTML("beforeend", '<div class="razorpay-container"><iframe></iframe></div>');
        document.head.innerHTML = '<meta name="viewport" content="theirs">';
        document.body.style.overflow = "hidden";
      }
      close() { /* A crashed frame never answers. */ }
      on() {}
    } as never;
    await openRazorpay({ orderId: "o", orderNumber: "HG-1", razorpayOrderId: "order_1", amount: 100, currency: "INR", keyId: "rzp_test_x", testMode: true, expiresIn: 60, prefill: { name: "", email: "" } }, { onSuccess: vi.fn(), onFailed: vi.fn(), onDismiss: vi.fn() });
    expect(document.querySelector(".razorpay-container")).not.toBeNull();
    closeRazorpay();
    expect(document.querySelector(".razorpay-container")).toBeNull();
    expect(document.querySelector('meta[name="viewport"]')?.getAttribute("content")).toBe("ours");
    expect(document.body.style.overflow).toBe("");
    expect(window.Razorpay).toBeUndefined();
  });

  it("lets the page and the check buttons be tapped again when our server confirms the payment first", async () => {
    document.head.innerHTML = '<meta name="viewport" content="ours">';
    document.body.innerHTML = '<div id="app"><button>Track Order</button></div><div id="hidden-before" inert></div>';
    // What Razorpay's own script does on open. It takes this back only after its frame answers close().
    window.Razorpay = class {
      open() {
        document.querySelector('meta[name="viewport"]')!.setAttribute("content", "theirs");
        document.body.style.contain = "initial";
        document.body.insertAdjacentHTML("beforeend", '<div class="razorpay-container"><iframe></iframe></div>');
        [...document.body.children].forEach((el) => { if (el.className !== "razorpay-container") el.setAttribute("inert", ""); });
      }
      close() { /* The frame is removed before it can answer. */ }
      on() {}
    } as never;
    const { onResolved } = setup();
    await openRazorpay({ orderId: "o", orderNumber: "HG-1", razorpayOrderId: "order_1", amount: 100, currency: "INR", keyId: "rzp_test_x", testMode: true, expiresIn: 60, prefill: { name: "", email: "" } }, { onSuccess: vi.fn(), onFailed: vi.fn(), onDismiss: vi.fn() });
    const app = document.querySelector("#app")!;
    expect(app.hasAttribute("inert")).toBe(true);
    await vi.advanceTimersByTimeAsync(26_000);
    expect(view()).toBe("hint");
    expect(document.querySelector(".rd-paywatch")!.hasAttribute("inert")).toBe(false);
    answer = { state: "paid" };
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onResolved).toHaveBeenCalledOnce();
    closeRazorpay();
    expect(app.hasAttribute("inert")).toBe(false);
    expect(document.querySelector("#hidden-before")!.hasAttribute("inert")).toBe(true);
    expect(document.body.style.contain).toBe("");
    expect(document.querySelector('meta[name="viewport"]')?.getAttribute("content")).toBe("ours");
  });
});

describe("dish photos", () => {
  it("shows only the owner's photo or the file they just picked", () => {
    expect(foodImage("https://x.supabase.co/storage/v1/object/public/canteen-menu-images/c/a.jpg")).toContain("a.jpg");
    expect(foodImage("blob:https://www.hungryz.in/123")).toBe("blob:https://www.hungryz.in/123");
    for (const value of ["food-indian", "anything", "", null, undefined]) expect(foodImage(value)).toBeUndefined();
  });
});
