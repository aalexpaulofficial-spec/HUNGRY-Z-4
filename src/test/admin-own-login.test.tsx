import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ user: null as { id: string; email: string } | null, listeners: [] as ((event: string, session: unknown) => void)[] }));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock("@/lib/backend-config", () => ({ backendConfigured: true }));
vi.mock("@/components/admin/AdminDashboard", () => ({ AdminDashboard: () => <h1>Dashboard</h1> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: {
    getUser: async () => ({ data: { user: m.user }, error: null }),
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null }) },
    onAuthStateChange: (run: (event: string, session: unknown) => void) => { m.listeners.push(run); return { data: { subscription: { unsubscribe: () => {} } } }; },
  },
  rpc: async (_: string, args: { _user_id: string }) => ({ data: args._user_id === "admin", error: null }),
} }));

const openAt = (path: string) => { vi.resetModules(); window.history.replaceState(null, "", path); };
afterEach(() => { cleanup(); openAt("/"); });

describe("where each page keeps its login", () => {
  it("gives admin a login of its own and leaves every other page on the normal one", async () => {
    for (const path of ["/admin", "/admin/"]) { openAt(path); expect((await import("@/lib/login-area")).loginStorageKey()).toBe("hungry-admin-login"); }
    for (const path of ["/", "/app", "/auth", "/canteen", "/administration"]) { openAt(path); expect((await import("@/lib/login-area")).loginStorageKey()).toBeUndefined(); }
  });

  it("asks for a fresh page when a link crosses between admin and the website", async () => {
    openAt("/");
    const { inWrongLoginArea } = await import("@/lib/login-area");
    expect(inWrongLoginArea()).toBe(false);
    window.history.pushState(null, "", "/auth");
    expect(inWrongLoginArea()).toBe(false);
    window.history.pushState(null, "", "/admin");
    expect(inWrongLoginArea()).toBe(true);
  });
});

describe("an open admin page whose login changes", { timeout: 20_000 }, () => {
  beforeEach(() => { m.listeners = []; m.user = { id: "admin", email: "admin@example.test" }; });
  async function open() {
    openAt("/admin");
    const { Route } = await import("@/routes/admin");
    const Page = (Route as unknown as { component: ComponentType }).component;
    render(<Page />);
    await screen.findByRole("heading", { name: "Dashboard" });
    // The page starts to listen just after it shows.
    await waitFor(() => expect(m.listeners.length).toBeGreaterThan(0));
  }
  it("closes the dashboard when the login ends", async () => {
    await open();
    m.user = null;
    act(() => m.listeners.at(-1)!("SIGNED_OUT", null));
    expect(await screen.findByText("Your admin login has ended. Please log in again.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Dashboard" })).not.toBeInTheDocument();
  });
  it("closes the dashboard when another account takes over", async () => {
    await open();
    m.user = { id: "student", email: "student@example.test" };
    act(() => m.listeners.at(-1)!("SIGNED_IN", { user: m.user }));
    expect(await screen.findByText(/student@example.test, which is not an admin/)).toBeInTheDocument();
  });
  it("stays open when the same admin's login is renewed", async () => {
    await open();
    await act(async () => { m.listeners.at(-1)!("TOKEN_REFRESHED", { user: m.user }); await new Promise((done) => setTimeout(done, 20)); });
    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  });
});
