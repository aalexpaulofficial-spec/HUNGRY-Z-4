import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  signInWithPassword: vi.fn(),
  signedIn: false, role: true,
  getUserError: null as Error | null,
  from: vi.fn(),
  level: { currentLevel: "aal2", nextLevel: "aal2" },
  enroll: vi.fn(), unenroll: vi.fn(), verify: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => { const call = async () => null; return { useServerFn: () => call }; });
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
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: mocks.level, error: null }),
        listFactors: async () => ({ data: { all: [{ id: "old", status: "unverified" }], totp: mocks.level.nextLevel === "aal2" ? [{ id: "f1" }] : [] }, error: null }),
        enroll: mocks.enroll,
        unenroll: mocks.unenroll,
        challengeAndVerify: mocks.verify,
      },
    },
    rpc: mocks.rpc,
    from: mocks.from,
    channel: () => { const channel = { on: () => channel, subscribe: () => channel }; return channel; },
    removeChannel: async () => "ok",
  },
}));
vi.mock("@/lib/hungry.functions", () => ({
  reviewCanteenLocationChange: vi.fn(),
  getAdminToday: vi.fn(async () => ({ orders: 0, money: 0, collected: 0, uncollected: 0, preparing: 0, ready: 0, late: 0, faculty: 0 })),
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
    mocks.level = { currentLevel: "aal2", nextLevel: "aal2" };
    mocks.enroll.mockReset().mockResolvedValue({ data: { id: "f2", totp: { uri: "otpauth://totp/test", secret: "TESTSECRET" } }, error: null });
    mocks.unenroll.mockReset().mockResolvedValue({ error: null });
    mocks.verify.mockReset().mockResolvedValue({ error: null });
    mocks.signedIn = false;
    mocks.role = true;
    mocks.getUserError = null;
    mocks.from.mockImplementation((table: string) => {
      if (table === "user_roles") {
        const roles = { select: () => roles, eq: () => roles, limit: async () => ({ data: mocks.role ? [{ role: "admin" }] : [], error: null }) };
        return roles;
      }
      const query = {
        select: () => query,
        eq: async () => ({ count: 0, data: null, error: null }),
        is: async () => ({ count: 0, data: null, error: null }),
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
    expect(screen.queryByRole("heading", { name: "Today" })).not.toBeInTheDocument();
  });

  it("turns away an account without the admin role and signs it out again", async () => {
    mocks.signInWithPassword.mockResolvedValue({ data: { user: { id: "student" } }, error: null });
    mocks.role = false;
    render(<AdminPage />);
    await submitLogin();

    expect(await screen.findByText(/password is correct, but this account does not have the Admin role/)).toBeInTheDocument();
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(screen.queryByRole("heading", { name: "Today" })).not.toBeInTheDocument();
  });

  it("opens the dashboard after Supabase sign-in and the role check", async () => {
    mocks.signInWithPassword.mockImplementation(async () => {
      mocks.signedIn = true;
      return { data: { user: { id: "test-admin-user" } }, error: null };
    });
    render(<AdminPage />);
    await submitLogin();

    expect(await screen.findByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({ email: "test-admin@example.invalid", password: "test-only-password" });
    await waitFor(() => expect(mocks.signInWithPassword).toHaveBeenCalledTimes(1));
  });

  const signIn = () => mocks.signInWithPassword.mockImplementation(async () => { mocks.signedIn = true; return { data: { user: { id: "test-admin-user" } }, error: null }; });
  const typeCode = (code: string) => { fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: code } }); fireEvent.submit(screen.getByLabelText("6-digit code").closest("form")!); };

  it("asks for the authenticator code after the password, and opens only with the right one", async () => {
    mocks.level = { currentLevel: "aal1", nextLevel: "aal2" };
    signIn();
    render(<AdminPage />);
    await submitLogin();
    expect(await screen.findByRole("heading", { name: "Enter your code" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Do this later" })).not.toBeInTheDocument();
    typeCode("123");
    expect(mocks.verify).not.toHaveBeenCalled();
    mocks.verify.mockResolvedValueOnce({ error: { code: "mfa_verification_failed", message: "Invalid TOTP code entered" } });
    typeCode("111111");
    expect(await screen.findByText(/Wrong code/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Today" })).not.toBeInTheDocument();
    mocks.verify.mockImplementation(async () => { mocks.level = { currentLevel: "aal2", nextLevel: "aal2" }; return { error: null }; });
    typeCode("222222");
    expect(await screen.findByRole("heading", { name: "Today" })).toBeInTheDocument();
    expect(mocks.verify).toHaveBeenLastCalledWith({ factorId: "f1", code: "222222" });
  });

  it("asks for the code again when the page is opened with only the password login", async () => {
    mocks.signedIn = true;
    mocks.level = { currentLevel: "aal1", nextLevel: "aal2" };
    render(<AdminPage />);
    expect(await screen.findByRole("heading", { name: "Enter your code" })).toBeInTheDocument();
    expect(screen.queryByText(/not an admin/)).not.toBeInTheDocument();
  });

  it("opens only after two-step login is set up, and says so when it is switched on", async () => {
    mocks.level = { currentLevel: "aal1", nextLevel: "aal1" };
    signIn();
    render(<AdminPage />);
    await submitLogin();
    expect(await screen.findByText("TESTSECRET")).toBeInTheDocument();
    expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "old" });
    expect(screen.queryByRole("button", { name: /later|skip/i })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Today" })).toBeNull();
    mocks.verify.mockImplementation(async () => { mocks.level = { currentLevel: "aal2", nextLevel: "aal2" }; return { error: null }; });
    typeCode("123456");
    expect(await screen.findByRole("heading", { name: "Today" })).toBeInTheDocument();
  });

  it("stays closed for an admin who signed in before without an authenticator app", async () => {
    mocks.signedIn = true;
    mocks.level = { currentLevel: "aal1", nextLevel: "aal1" };
    render(<AdminPage />);
    expect(await screen.findByRole("heading", { name: "Protect your login" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Today" })).toBeNull();
  });

  it("lets the admin try again when the set-up could not be prepared", async () => {
    mocks.level = { currentLevel: "aal1", nextLevel: "aal1" };
    mocks.enroll.mockResolvedValueOnce({ data: null, error: new Error("offline") });
    signIn();
    render(<AdminPage />);
    await submitLogin();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("TESTSECRET")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Today" })).toBeNull();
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
