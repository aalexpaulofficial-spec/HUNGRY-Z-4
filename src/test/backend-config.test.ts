import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Supabase browser configuration", () => {
  it("requires both the project URL and a public key", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "");
    const config = await import("@/lib/backend-config");
    expect(config.backendConfigured).toBe(false);
  });

  it("accepts either the publishable key or the legacy anon key", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "legacy-public-key");
    const config = await import("@/lib/backend-config");
    expect(config.backendConfigured).toBe(true);
  });
});
