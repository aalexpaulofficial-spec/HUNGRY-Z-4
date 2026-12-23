import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAINTENANCE_MESSAGE } from "@/lib/access";
import { DEFAULT_WEEKLY_HOURS } from "@/lib/canteen-availability";
import { HomeTab } from "@/routes/_authenticated/app";

afterEach(cleanup);

const canteen = {
  id: "canteen-1", name: "North Canteen", university_name: "Example University", campus_location: "Main Block",
  visibility: "public", is_active: true, availability_mode: "open" as const,
  operating_hours: DEFAULT_WEEKLY_HOURS, timezone: "Asia/Kolkata",
};
const menu = [{ id: "item-1", canteen_id: canteen.id, name: "Masala Dosa", description: "Crisp dosa", image: "food-indian", price: 80, category: "Breakfast", veg: true, prep_minutes: 8, counter: "Counter 1", tag: null, available: true, stock: null }];

describe("customer Home", () => {
  it("shows the same HUNGRY Z banner to everyone while the menu is unpublished", () => {
    const goMenu = vi.fn();
    render(<HomeTab menu={[]} canteen={canteen} onOpen={vi.fn()} onAdd={vi.fn()} goMenu={goMenu} />);
    const banner = screen.getByTestId("canteen-default-banner");
    expect(banner).toHaveTextContent("North Canteen · Example University");
    expect(banner).toHaveTextContent("Browse campus food.");
    fireEvent.click(screen.getByRole("button", { name: /Order now/ }));
    expect(goMenu).toHaveBeenCalled();
  });

  it("shows Popular Now and leaves the banner off once the menu is live", () => {
    render(<HomeTab menu={menu} canteen={canteen} onOpen={vi.fn()} onAdd={vi.fn()} goMenu={vi.fn()} />);
    expect(screen.queryByTestId("canteen-default-banner")).toBeNull();
    expect(screen.getByRole("region", { name: "Popular Now" })).toBeInTheDocument();
    expect(screen.queryByText(MAINTENANCE_MESSAGE)).toBeNull();
  });

  it("shows the maintenance notice above the live menu, in exactly the agreed words", () => {
    render(<HomeTab menu={menu} canteen={{ ...canteen, visibility: "maintenance" }} notice={<p role="status">{MAINTENANCE_MESSAGE}</p>} onOpen={vi.fn()} onAdd={vi.fn()} goMenu={vi.fn()} />);
    expect(screen.getByText("This canteen is currently under maintenance. Please check back later.")).toBeInTheDocument();
    expect(screen.getAllByText("Masala Dosa").length).toBeGreaterThan(0);
  });
});
