// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const workerSource = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

function createWorker() {
  const listeners = new Map<string, (event: unknown) => void>();
  const self = {
    location: { origin: "https://www.hungryz.in" },
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
  };
  runInNewContext(workerSource, {
    self,
    caches: { match: async () => new Response("offline", { headers: { "Content-Type": "text/html" } }) },
    fetch: async () => { throw new TypeError("offline"); },
    Response,
    URL,
  });
  return listeners;
}

describe("PWA service worker navigation handling", () => {
  it("returns an explicit offline response instead of a successful app route", async () => {
    const listeners = createWorker();
    let responsePromise: Promise<Response> | undefined;
    listeners.get("fetch")?.({
      request: { method: "GET", url: "https://www.hungryz.in/app", mode: "navigate" },
      respondWith: (response: Promise<Response>) => { responsePromise = response; },
    });

    const response = await responsePromise;
    expect(response?.status).toBe(503);
    expect(response?.headers.get("X-HUNGRY-OFFLINE")).toBe("1");
  });

  it("keeps the canteen page and its files for offline use, and nothing else", async () => {
    const stored = new Map<string, Response>();
    const listeners = new Map<string, (event: unknown) => void>();
    const requested: string[] = [];
    runInNewContext(workerSource, {
      self: { location: { origin: "https://www.hungryz.in" }, addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener) },
      caches: { open: async () => ({ match: async (key: string) => stored.get(key), put: async (key: string, value: Response) => { stored.set(key, value); } }) },
      fetch: async (path: string) => { requested.push(path); const response = new Response("x"); Object.defineProperty(response, "type", { value: "basic" }); return response; },
      Response, URL,
    });
    let done: Promise<unknown> | undefined;
    listeners.get("message")?.({
      data: { type: "HUNGRYZ_KEEP_CANTEEN", urls: ["/assets/canteen.js", "/_serverFn/abc", "/app", "https://evil.test/assets/x.js", "/assets/canteen.css"] },
      waitUntil: (work: Promise<unknown>) => { done = work; },
    });
    await done;
    expect([...stored.keys()].sort()).toEqual(["/assets/canteen.css", "/assets/canteen.js", "/canteen"]);
    expect(requested).toHaveLength(3);
  });

  it("does not intercept server functions or API calls", () => {
    const listeners = createWorker();
    for (const pathname of ["/_serverFn", "/api/public/razorpay-webhook"]) {
      let intercepted = false;
      listeners.get("fetch")?.({
        request: { method: "GET", url: `https://www.hungryz.in${pathname}`, mode: "cors" },
        respondWith: () => { intercepted = true; },
      });
      expect(intercepted).toBe(false);
    }
  });
});
