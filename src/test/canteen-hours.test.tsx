import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CanteenHours } from "@/components/foodexa/CanteenHours";
import { DEFAULT_WEEKLY_HOURS } from "@/lib/canteen-availability";

afterEach(cleanup);
const day = { open: "09:00", close: "17:00" };
const canteen = { is_active: true, visibility: "public", availability_mode: "schedule" as const, operating_hours: { ...DEFAULT_WEEKLY_HOURS, mon: day, tue: day, wed: null } };
const noonMonday = new Date("2026-01-12T06:30:00Z");

describe("opening hours for customers", () => {
  it("shows the status, today's hours and the whole week, and follows live changes", () => {
    const { rerender } = render(<CanteenHours canteen={canteen} now={noonMonday} />);
    expect(screen.getByRole("status")).toHaveTextContent("Open Now");
    expect(screen.getByText("Today: 09:00 AM – 05:00 PM")).toBeInTheDocument();
    const week = within(screen.getByLabelText("Weekly opening hours")).getAllByRole("listitem");
    expect(week.map((li) => li.textContent)).toEqual(["Monday09:00 AM – 05:00 PM", "Tuesday09:00 AM – 05:00 PM", "WednesdayClosed", "ThursdayOpen 24 Hours", "FridayOpen 24 Hours", "SaturdayOpen 24 Hours", "SundayOpen 24 Hours"]);
    expect(week[0]).toHaveAttribute("aria-current", "date");
    rerender(<CanteenHours canteen={{ ...canteen, operating_hours: { ...canteen.operating_hours, mon: { open: "14:00", close: "20:00" } } }} now={noonMonday} />);
    expect(screen.getByRole("status")).toHaveTextContent("Closed");
    expect(screen.getByText("Opens today at 02:00 PM")).toBeInTheDocument();
  });
  it("says what is happening when the owner overrides the schedule", () => {
    const { rerender } = render(<CanteenHours canteen={{ ...canteen, availability_mode: "closed" }} now={noonMonday} />);
    expect(screen.getByRole("status")).toHaveTextContent("Closed");
    expect(screen.getByText(/The owner has temporarily closed/)).toBeInTheDocument();
    rerender(<CanteenHours canteen={{ ...canteen, availability_mode: "open", operating_hours: { ...canteen.operating_hours, mon: null } }} now={noonMonday} />);
    expect(screen.getByRole("status")).toHaveTextContent("Open Now");
    expect(screen.getByText("Taking orders now")).toBeInTheDocument();
  });
});
