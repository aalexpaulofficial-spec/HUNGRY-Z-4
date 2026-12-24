import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  signInWithPassword: vi.fn(),
  signedIn: false,
  getUserError: null as Error | null,
  from: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({ useServerFn: () => vi.fn() }));
vi.mock("@tanstack/react-router", async () => {
  const React = await import("react");
  return {
    createFileRoute: () => (options: unknown) => options,
    Link: ({ to, children, ...props }: React.PropsWithChildren<{ to: string }>) =>
      React.createElement("a", { href: to, ...props }, children),
  };
});
vi.mock("@/lib/backend-config", () => ({ backendConfigured: true }));
vi.mock("@/lib/back-nav", () => ({ BackButton: () => null, useBackStep: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: mocks.signedIn ? { id: "test-admin-user", email: "student@example.com" } : null }, error: mocks.getUserError }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
      resetPasswordForEmail: mocks.resetPasswordForEmail,
    },
    rpc: mocks.rpc,
    from: mocks.from,
    channel: () => { const channel = { on: () => channel, subscribe: () => channel }; return channel; },
    removeChannel: async () => "ok",
  },
}));
vi.mock("@/lib/hungry.functions", () => ({
  reviewCanteenLocationChange: vi.fn(),
  approveApplication: vi.fn(),
  issueCanteenOwnerCredentials: vi.fn(),
  approveRefund: vi.fn(),
  createCoupon: vi.fn(),
  rejectApplication: vi.fn(),
  rejectRefund: vi.fn(),
  setCanteenVisibility: vi.fn(),
  setCouponActive: vi.fn(),
}));

import { Route } from "@/routes/admin";

const AdminPage = (Route as unknown as { component: ComponentType }).component;

describe("admin login flow", () => {
  beforeEach(() => {
    mocks.rpc.mockReset().mockImplementation(async () => ({ data: mocks.signedIn, error: null }));
    mocks.signOut.mockReset().mockImplementation(async () => { mocks.signedIn = false; });
    mocks.resetPasswordForEmail.mockReset().mockResolvedValue({ error: null });
    mocks.signInWithPassword.mockReset();
    mocks.signedIn = false;
    mocks.getUserError = null;
    mocks.from.mockImplementation(() => {
      const query = {
        select: () => query,
        eq: () => Object.assign(Promise.resolve({ count: 0, data: null, error: null }), { not: async () => ({ count: 0, data: null, error: null }) }),
        order: async () => ({ data: [], error: null }),
      };
      return query;
    });
  });

  async function submitLogin() {
    await screen.findByRole("heading", { name: "Admin Login" });
    fireEvent.change(screen.getByRole("textbox", { name: "Admin Email" }), {
      target: { value: "test-admin@example.invalid" },
    });
    fireEvent.change(screen.getByLabelText("Admin Password"), {
      target: { value: "test-only-password" },
    });
    fireEvent.submit(screen.getByLabelText("Admin Email").closest("form")!);
  }

  it("shows the login form without a connection error when no session exists", async () => {
    mocks.getUserError = Object.assign(new Error("Auth session missing"), { name: "AuthSessionMissingError" });
    render(<AdminPage />);

    expect(await screen.findByRole("heading", { name: "Admin Login" })).toBeInTheDocument();
    expect(screen.queryByText("Could not verify the current Supabase session. Please try signing in again.")).not.toBeInTheDocument();
  });

  it("keeps genuine Supabase session errors visible", async () => {
    mocks.getUserError = new Error("Network request failed");
    render(<AdminPage />);

    expect(await screen.findByText("Could not verify the current Supabase session. Please try signing in again.")).toBeInTheDocument();
  });

  it("rejects a wrong password and never asks for the admin role", async () => {
    mocks.signInWithPassword.mockResolvedValue({ data: { user: null }, error: { code: "invalid_credentials", message: "Invalid login credentials" } });
    render(<AdminPage />);
    await submitLogin();

    expect(await screen.findByText("Wrong email or password.")).toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Canteen applications" })).not.toBeInTheDocument();
  });

  it("turns away an account without the admin role and signs it out again", async () => {
    mocks.signInWithPassword.mockResolvedValue({ data: { user: { id: "student" } }, error: null });
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    render(<AdminPage />);
    await submitLogin();

    expect(await screen.findByText(/password is correct, but this account does not have the Admin role/)).toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenCalledWith("has_role", { _user_id: "student", _role: "admin" });
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(screen.queryByRole("heading", { name: "Canteen applications" })).not.toBeInTheDocument();
  });

  it("opens the dashboard after Supabase sign-in and the role check", async () => {
    mocks.signInWithPassword.mockImplementation(async () => {
      mocks.signedIn = true;
      return { data: { user: { id: "test-admin-user" } }, error: null };
    });
    render(<AdminPage />);
    await submitLogin();

    expect(await screen.findByRole("heading", { name: "Canteen applications" })).toBeInTheDocument();
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({ email: "test-admin@example.invalid", password: "test-only-password" });
    await waitFor(() => expect(mocks.signInWithPassword).toHaveBeenCalledTimes(1));
  });

  it("says which account is already signed in instead of blaming the password", async () => {
    mocks.signedIn = true;
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    render(<AdminPage />);

    expect(await screen.findByText(/signed in as student@example.com, which is not an admin/)).toBeInTheDocument();
    expect(screen.getByLabelText("Admin Password")).not.toHaveAttribute("aria-invalid");
  });

  it("emails a password reset link without revealing whether the account exists", async () => {
    render(<AdminPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Forgot password?" }));
    fireEvent.change(screen.getByLabelText("Admin Email"), { target: { value: "test-admin@example.invalid" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByRole("status")).toHaveTextContent("If an account exists");
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith("test-admin@example.invalid", { redirectTo: "https://hungryz.in/reset-password" });
  });
});
