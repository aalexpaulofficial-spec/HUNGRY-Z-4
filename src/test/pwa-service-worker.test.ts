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
