import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/components/foodexa/use-gsap", () => ({ useGsap: () => null }));
vi.mock("@/components/foodexa/Phone", () => ({ Phone: () => <div aria-hidden="true" /> }));
vi.mock("@tanstack/react-start", async (original) => ({ ...(await original<object>()), useServerFn: () => load }));

import { Pricing } from "@/components/foodexa/Pricing";
import { STUDENT_SCANNER_PLANS } from "@/lib/scanner";
import { DEFAULT_PLANS } from "@/lib/subscription-plans";

describe("public pricing", () => {
  afterEach(() => cleanup());

  it("shows the four subscription plans instead of HUNGRY AI, which stays in the code", () => {
    load.mockRejectedValue(new Error("offline"));
    const { container } = render(<Pricing />);
    const cards = [...container.querySelectorAll("article")].map((card) => within(card));
    expect(cards).toHaveLength(4);
    for (const [i, [name, price, period]] of ([["Weekly", "₹39", "for 7 days"], ["Monthly", "₹149", "for 1 month"], ["Semester", "₹799", "for 6 months"], ["Yearly", "₹1,499", "for 12 months"]] as const).entries()) {
      expect(cards[i]!.getByRole("heading", { name })).toBeInTheDocument();
      expect(cards[i]!.getByText(price)).toBeInTheDocument();
      expect(cards[i]!.getByText(period)).toBeInTheDocument();
    }
    expect(container.textContent).not.toMatch(/HUNGRY AI|NUTRI|INSIGHT|AI usage/);
    expect(STUDENT_SCANNER_PLANS).toHaveLength(3);
    expect(screen.getByText(/An active plan is needed to place food orders/)).toBeInTheDocument();
    expect(screen.getByText(/Canteens keep 100% of their eligible food sales/)).toBeInTheDocument();
  });

  it("uses the prices the admin has set", async () => {
    load.mockResolvedValue({ required: true, plans: [{ ...DEFAULT_PLANS[0]!, price: 45 }] });
    render(<Pricing />);
    await waitFor(() => expect(screen.getByText("₹45")).toBeInTheDocument());
    expect(screen.queryByText("₹149")).not.toBeInTheDocument();
  });
});
