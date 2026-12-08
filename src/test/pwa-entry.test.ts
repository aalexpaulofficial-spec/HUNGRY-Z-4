// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const script = readFileSync(new URL("../../public/pwa-install-capture.js", import.meta.url), "utf8");

function runCapture(pathname: string, standalone: boolean) {
  const replace = vi.fn();
  const window = {
    __hungryPwaInstallState: undefined as { prompts: Record<string, unknown> } | undefined,
    isSecureContext: false,
    location: { pathname, replace },
    matchMedia: () => ({ matches: standalone }),
    addEventListener: vi.fn(),
  };
  runInNewContext(script, { window, navigator: { standalone }, document: { querySelector: () => null } });
  return replace;
}

describe("installed student app entry", () => {
  it("routes standalone launches at the origin root to the introduction and auth flow", () => {
    expect(runCapture("/", true)).toHaveBeenCalledWith("/auth?hungry_app=student");
  });

  it("keeps the public website root unchanged in a normal browser", () => {
    expect(runCapture("/", false)).not.toHaveBeenCalled();
  });
});
