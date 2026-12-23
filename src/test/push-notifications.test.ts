// @vitest-environment node
// The real service worker's push and click handling: app open, minimised and closed, on Android and iPhone.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const SITE = "https://www.hungryz.in";
type Win = { url: string; visibilityState: string; postMessage: ReturnType<typeof vi.fn>; navigate: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
const win = (path: string, visibilityState: "visible" | "hidden"): Win => {
  const w = { url: SITE + path, visibilityState, postMessage: vi.fn(), navigate: vi.fn(), focus: vi.fn() } as Win;
  w.navigate.mockResolvedValue(w);
  return w;
};

function worker(windows: Win[], endpoint = "https://fcm.googleapis.com/fcm/send/x") {
  const listeners = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn(async (_title: string, _options: Record<string, unknown>) => {});
  const openWindow = vi.fn(async (_url: string) => {});
  runInNewContext(source, {
    self: {
      location: { origin: SITE },
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
      clients: { matchAll: async () => windows, openWindow },
      registration: { showNotification, pushManager: { getSubscription: async () => ({ endpoint }) } },
    },
    caches: {}, Response, URL,
  });
  const fire = async (type: string, event: object) => { let done: Promise<unknown> = Promise.resolve(); listeners.get(type)!({ ...event, waitUntil: (p: Promise<unknown>) => { done = p; } }); await done; };
  const push = (id = "n1") => fire("push", { data: { json: () => ({ title: "Ready for pickup", body: "Order HG-1", href: "/app?orderId=1", notificationId: id }) } });
  const click = (href: string) => fire("notificationclick", { notification: { close: vi.fn(), data: { href } } });
  return { push, click, showNotification, openWindow };
}

describe("push notifications", () => {
  it("shows on the lock screen when the app is closed or minimised", async () => {
    for (const windows of [[], [win("/app", "hidden")]]) {
      const w = worker(windows);
      await w.push();
      expect(w.showNotification).toHaveBeenCalledTimes(1);
      expect(w.showNotification.mock.calls[0]![1]).toMatchObject({ tag: "hz-n1", data: { href: "/app?orderId=1" } });
    }
  });
  it("does not repeat a notification the open app already shows", async () => {
    const open = win("/app", "visible"), w = worker([open]);
    await w.push();
    expect(open.postMessage).toHaveBeenCalledTimes(1);
    expect(w.showNotification).not.toHaveBeenCalled();
  });
  it("always shows it on iPhone, where a silent push would end the subscription", async () => {
    const w = worker([win("/app", "visible")], "https://web.push.apple.com/abc");
    await w.push();
    expect(w.showNotification).toHaveBeenCalledTimes(1);
  });
  it("gives each notification its own tag, so repeats replace instead of stacking", async () => {
    const w = worker([]);
    await w.push("a"); await w.push("a"); await w.push("b");
    expect(w.showNotification.mock.calls.map((c) => c[1]["tag"])).toEqual(["hz-a", "hz-a", "hz-b"]);
  });
  it("opens the order: in the running app, or in a new window when it is closed", async () => {
    const app = win("/app", "hidden"), kitchen = win("/canteen", "hidden");
    const running = worker([kitchen, app]);
    await running.click("/app?orderId=1");
    expect(app.navigate).toHaveBeenCalledWith(`${SITE}/app?orderId=1`);
    expect(app.focus).toHaveBeenCalled();
    expect(kitchen.navigate).not.toHaveBeenCalled();
    const closed = worker([]);
    await closed.click("/app?orderId=1");
    expect(closed.openWindow).toHaveBeenCalledWith(`${SITE}/app?orderId=1`);
  });
  it("still opens the order when the running window can't be moved", async () => {
    const stuck = win("/app", "hidden");
    stuck.navigate.mockRejectedValue(new TypeError("not controlled"));
    const w = worker([stuck]);
    await w.click("/app?orderId=1");
    expect(w.openWindow).toHaveBeenCalledWith(`${SITE}/app?orderId=1`);
  });
  it("never opens another website", async () => {
    for (const href of ["https://evil.example", "//evil.example"]) {
      const w = worker([]);
      await w.click(href);
      expect(w.openWindow).toHaveBeenCalledWith(`${SITE}/app`);
    }
  });
});
