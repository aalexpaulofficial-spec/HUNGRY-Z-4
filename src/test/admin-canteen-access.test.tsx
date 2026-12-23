import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fn = vi.hoisted(() => ({ issue: vi.fn(), ids: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/maps/LocationPreview", () => ({ LocationPreview: () => null }));
vi.mock("@/lib/hungry.functions", () => ({
  approveApplication: vi.fn(), approveRefund: vi.fn(), checkOpenRefunds: vi.fn(), checkRefundStatus: vi.fn(), createCoupon: vi.fn(), inspectRefund: vi.fn(), rejectApplication: vi.fn(), rejectRefund: vi.fn(),
  openRefundRequest: vi.fn(), reviewCanteenLocationChange: vi.fn(), setCanteenVisibility: vi.fn(), setCouponActive: vi.fn(), issueCanteenOwnerCredentials: fn.issue, listCanteenOwnerIds: fn.ids,
}));
import { CanteensPanel, type Application, type Canteen } from "@/components/admin/AdminPanels";

const base = { university_name: "Uni", visibility: "public", owner_user_id: "o" };
const rows: Canteen[] = [
  { ...base, id: "c1", code: "TESTAAA", name: "South", contact_email: "south@example.com", application_id: "a1", campus_location: "Block A" },
  { ...base, id: "c2", code: "TESTBBB", name: "North", contact_email: "north@example.com", application_id: "a2" },
];
const applications = [{ id: "a1", owner_name: "Priya", owner_phone: "9800000001" }] as Application[];
const copied = vi.fn(async (_: string) => {});
const show = () => render(<CanteensPanel rows={rows} applications={applications} reload={async () => {}} />);

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copied } });
  copied.mockClear();
  fn.issue.mockReset().mockResolvedValue({ ownerLoginId: "TESTID1", ownerLoginCode: "TESTPW1", emailSent: true });
  fn.ids.mockReset().mockResolvedValue([{ canteen_id: "c1", login_id: "TESTID1" }]);
});
afterEach(cleanup);

describe("canteen owner access for admins", () => {
  it("copies the Owner ID, Canteen Code and email, and shows the owner's details", async () => {
    show();
    for (const [name, value] of [["Copy Canteen Owner ID for South", "TESTID1"], ["Copy canteen code for South", "TESTAAA"], ["Copy email of South", "south@example.com"], ["Copy phone of South", "9800000001"]] as const) {
      fireEvent.click(await screen.findByRole("button", { name, hidden: true }));
      expect(copied).toHaveBeenLastCalledWith(value);
    }
    expect(screen.getByText("Priya")).toBeInTheDocument();
  });

  it("changes nothing until confirmed, then shows the new code only until the admin leaves the page", async () => {
    const page = show();
    const reset = await screen.findByRole("button", { name: "Reset Owner Password Code for South" });
    expect(reset).toHaveTextContent("Reset Code");
    expect(screen.getByText("Protected")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy Owner Password Code for South" })).not.toBeInTheDocument();
    fireEvent.click(reset);
    expect(fn.issue).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reset code" }));
    const dialog = await screen.findByRole("alertdialog", { name: "New Owner Password Code" });
    expect(fn.issue).toHaveBeenCalledWith({ data: { canteenId: "c1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy new Owner Password Code" }));
    expect(copied).toHaveBeenLastCalledWith("TESTPW1");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(dialog).toHaveTextContent("TESTPW1");
    fireEvent.click(within(dialog).getByRole("button", { name: "I have saved it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    copied.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Copy Owner Password Code for South" }));
    expect(copied).toHaveBeenLastCalledWith("TESTPW1");
    page.unmount();
    show();
    await screen.findByText("Protected");
    expect(document.body.textContent).not.toContain("TESTPW1");
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("TESTPW1");
  });

  it("offers Generate for a canteen without a login, and says when the email failed", async () => {
    fn.issue.mockResolvedValue({ ownerLoginId: "TESTID2", ownerLoginCode: "TESTPW2", emailSent: false });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Generate Owner Password Code for North" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Generate code" }));
    const dialog = await screen.findByRole("alertdialog", { name: "New Owner Password Code" });
    expect(dialog).toHaveTextContent("could not be sent");
  });

  it("shows no code when the server refuses", async () => {
    fn.issue.mockRejectedValue(new Error("Forbidden"));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Reset Owner Password Code for South" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reset code" }));
    expect(await screen.findByText("Forbidden")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
