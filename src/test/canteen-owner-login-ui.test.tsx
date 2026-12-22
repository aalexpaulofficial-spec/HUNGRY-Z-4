import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  useServerFn: () => vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { setSession: vi.fn() } },
}));

import { CanteenSection } from "@/components/foodexa/CanteenSection";

describe("canteen owner login UI", () => {
  afterEach(() => cleanup());

  // Registration was simplified (migration 0028): no FSSAI or owner-ID documents,
  // only the six contact fields plus an optional canteen photo.
  it("validates the simplified registration fields and only accepts image files for the optional photo", async () => {
    render(<CanteenSection />);
    expect(screen.queryByLabelText(/FSSAI/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/government ID/i)).not.toBeInTheDocument();

    const photo = screen.getByLabelText("Upload canteen photo") as HTMLInputElement;
    expect(photo.accept).toBe("image/jpeg,image/png,image/webp,image/avif");
    fireEvent.change(photo, { target: { files: [new File(["not an image"], "notes.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a JPG, PNG, WebP, or AVIF image.");
    expect(screen.getByText("No photo selected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));
    for (const message of ["Enter the owner's name", "Enter a valid phone number", "Enter a valid email", "Enter the canteen name", "Enter the university / campus", "Enter the campus location"]) {
      expect(await screen.findByText(message)).toBeInTheDocument();
    }

    fireEvent.change(photo, { target: { files: [new File(["png"], "canteen.png", { type: "image/png" })] } });
    expect(await screen.findByText("canteen.png")).toBeInTheDocument();
    expect(screen.queryByText(/Choose a JPG, PNG, WebP/)).not.toBeInTheDocument();
  });

  it("shows separate labeled owner credentials and preserves the registration link below them", async () => {
    render(<CanteenSection />);
    fireEvent.click(screen.getByRole("button", { name: /canteen login/i }));

    const ownerId = await screen.findByLabelText("Canteen Owner ID (7 characters)");
    const passwordCode = await screen.findByLabelText("Canteen Owner Password Code (7 characters)");
    expect(ownerId).toHaveAttribute("placeholder", "ABC1234");
    expect(passwordCode).toHaveAttribute("placeholder", "ABC1234");
    expect(ownerId).toHaveAttribute("maxLength", "7");
    expect(passwordCode).toHaveAttribute("maxLength", "7");
    expect(await screen.findByRole("button", { name: "Open dashboard" })).toBeInTheDocument();

    const registerLink = screen.getByRole("button", { name: "Not approved yet? Register your canteen" });
    expect(ownerId.compareDocumentPosition(passwordCode) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(passwordCode.compareDocumentPosition(registerLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(registerLink).toHaveClass("text-primary-bright");

    fireEvent.click(registerLink);
    await waitFor(() => expect(screen.getByRole("button", { name: "Submit application" })).toBeInTheDocument());
  });
});
