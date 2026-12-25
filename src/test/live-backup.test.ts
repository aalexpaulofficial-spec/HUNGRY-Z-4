import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveBackup } from "@/lib/live-backup";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it("loads often while the live connection is down, and seldom while it works", () => {
  const reload = vi.fn(), backup = liveBackup(reload);
  vi.advanceTimersByTime(30_000);
  expect(reload).toHaveBeenCalledTimes(3);
  backup.status("SUBSCRIBED");
  expect(reload).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(55_000);
  expect(reload).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(10_000);
  expect(reload).toHaveBeenCalledTimes(5);
  backup.status("CHANNEL_ERROR");
  vi.advanceTimersByTime(20_000);
  expect(reload.mock.calls.length).toBeGreaterThanOrEqual(6);
  backup.stop();
  const before = reload.mock.calls.length;
  vi.advanceTimersByTime(120_000);
  window.dispatchEvent(new Event("online"));
  expect(reload).toHaveBeenCalledTimes(before);
});

it("loads at once when the internet or the page is back, and never while hidden or offline", () => {
  const reload = vi.fn(), backup = liveBackup(reload);
  const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  vi.advanceTimersByTime(60_000);
  expect(reload).not.toHaveBeenCalled();
  seen.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(reload).toHaveBeenCalledTimes(1);
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  vi.advanceTimersByTime(60_000);
  expect(reload).toHaveBeenCalledTimes(1);
  online.mockReturnValue(true);
  window.dispatchEvent(new Event("online"));
  expect(reload).toHaveBeenCalledTimes(2);
  backup.stop();
});
