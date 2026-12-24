// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const raiseAlert = vi.hoisted(() => vi.fn(async (_: { detail: string }) => {}));
vi.mock("@/lib/alerts.server", () => ({ raiseAlert }));
import { alertServerError } from "@/lib/server-error-alert";

beforeEach(() => raiseAlert.mockClear());

it("never says pages are crashing because a visitor left", async () => {
  const left = new AbortController();
  left.abort();
  await alertServerError(new Request("https://x.test/app", { signal: left.signal }), new Error("anything"));
  await alertServerError(new Request("https://x.test/app"), new Error("aborted"));
  await alertServerError(new Request("https://x.test/app"), Object.assign(new Error("stopped"), { name: "AbortError" }));
  await alertServerError(new Request("https://x.test/app"), new Error("render failed", { cause: new Error("aborted") }));
  expect(raiseAlert).not.toHaveBeenCalled();
});

it("reports a real crash without the private part of the address", async () => {
  await alertServerError(new Request("https://x.test/auth?code=SECRET"), new Error("Cannot read properties of undefined"));
  expect(raiseAlert).toHaveBeenCalledTimes(1);
  expect(raiseAlert.mock.calls[0]![0].detail).toContain("/auth");
  expect(raiseAlert.mock.calls[0]![0].detail).not.toContain("SECRET");
});
