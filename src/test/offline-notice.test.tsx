import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OfflineNotice } from "@/components/foodexa/OfflineNotice";

afterEach(() => { cleanup(); vi.restoreAllMocks(); document.documentElement.lang = "en"; });

it("says so while the internet is gone, in the dashboard's language, and goes away when it is back", () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  render(<OfflineNotice />);
  expect(screen.getByRole("status").textContent).toBe("");
  online.mockReturnValue(false);
  act(() => { window.dispatchEvent(new Event("offline")); });
  expect(screen.getByRole("status").textContent).toBe("No internet. This page may be out of date.");
  online.mockReturnValue(true);
  act(() => { window.dispatchEvent(new Event("online")); });
  expect(screen.getByRole("status").textContent).toBe("");
  document.documentElement.lang = "ta";
  online.mockReturnValue(false);
  act(() => { window.dispatchEvent(new Event("offline")); });
  expect(screen.getByRole("status").textContent).toContain("இணையம் இல்லை");
});
