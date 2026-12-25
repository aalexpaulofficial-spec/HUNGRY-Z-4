import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { OrderCard, TrackOrderPanel, type Order, type OrderActions } from "@/components/canteen/OrderBoard";
import { DASHBOARD_LANGUAGES, loadDashboardLanguage, translateDashboardText } from "@/lib/dashboard-language";

const actions = { busy: false, printing: false } as OrderActions;
const order = (seconds: number) => ({ id: "o1", order_number: "HG-PAY1", customer_name: "Asha", customer_role: "student", lines: [{ name: "Dosa", qty: 1, price: 60 }], subtotal: 60, total: 60, discount: 0, pickup_code: "", counter: "Counter 1", status: "pending_payment", created_at: new Date().toISOString(), payment_due_at: new Date(Date.now() + seconds * 1000).toISOString(), order_type: "dine_in", payment_method: "counter", payment_status: "unpaid" }) as unknown as Order;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the owner's Pay at Counter timer", () => {
  it("counts down on the order card and stops at zero", () => {
    render(<OrderCard order={order(70)} photoOf={() => ""} selected={false} highlighted={false} onSelect={() => undefined} actions={actions} />);
    expect(screen.getByText("Time left to pay")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("01:10");
    act(() => { vi.advanceTimersByTime(15_000); });
    expect(screen.getByRole("timer")).toHaveTextContent("00:55");
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByRole("timer")).toHaveTextContent("00:00");
    expect(screen.getByText("Time is up")).toBeInTheDocument();
  });
  it("counts down in the order's side panel and still says until when", () => {
    render(<TrackOrderPanel order={order(600)} photoOf={() => ""} spot={null} actions={actions} open onClose={() => undefined} onAddLocation={() => undefined} empty="" />);
    expect(screen.getAllByRole("timer")[0]).toHaveTextContent("10:00");
    expect(screen.getAllByText("Held until")[0]).toBeInTheDocument();
  });
  it("is translated in every dashboard language", async () => {
    vi.useRealTimers();
    for (const { value: code } of DASHBOARD_LANGUAGES.filter((language) => language.value !== "en")) {
      await loadDashboardLanguage(code);
      for (const text of ["Time left to pay", "Time is up"]) expect(translateDashboardText(text, code), `${code}: ${text}`).not.toBe(text);
    }
  });
});
