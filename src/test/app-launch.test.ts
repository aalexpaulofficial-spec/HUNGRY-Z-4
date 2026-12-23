import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finishAppLaunch, setLaunchCheckingSession } from "@/lib/app-launch";
import { iosSplashLinks } from "@/lib/ios-splash";

const root = document.documentElement;

describe("installed app launch screen", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "performance"] }); root.dataset.appLaunch = "on"; });
  afterEach(() => { vi.useRealTimers(); delete root.dataset.appLaunch; document.body.innerHTML = ""; setLaunchCheckingSession(false); });

  it("does nothing in a normal browser tab", () => {
    delete root.dataset.appLaunch;
    expect(finishAppLaunch(() => true)).toBeUndefined();
  });

  it("stays up while the saved login or first screen is loading, then fades away", () => {
    setLaunchCheckingSession(true);
    document.body.innerHTML = '<div class="hz-global-loading"></div>';
    finishAppLaunch(() => true);
    vi.advanceTimersByTime(2000);
    expect(root.dataset.appLaunch).toBe("on");
    setLaunchCheckingSession(false);
    vi.advanceTimersByTime(200);
    expect(root.dataset.appLaunch).toBe("on");
    document.body.innerHTML = "";
    vi.advanceTimersByTime(100);
    expect(root.dataset.appLaunch).toBe("done");
    vi.advanceTimersByTime(500);
    expect(root.dataset.appLaunch).toBeUndefined();
  });

  it("never blocks the app for longer than a few seconds", () => {
    finishAppLaunch(() => false);
    vi.advanceTimersByTime(9000);
    expect(root.dataset.appLaunch).toBeUndefined();
  });

  it("is white in the app settings and has every image it names", () => {
    const manifest = JSON.parse(readFileSync("public/manifest-student.webmanifest", "utf8"));
    expect([manifest.background_color, manifest.theme_color]).toEqual(["#ffffff", "#ffffff"]);
    for (const path of [...manifest.icons.map((icon: { src: string }) => icon.src), ...iosSplashLinks.map((link) => link.href)]) expect(existsSync(`public${path}`), path).toBe(true);
  });

  it("keeps the offline logos inside the offline page", () => {
    const offline = readFileSync("public/offline.html", "utf8");
    expect(offline.match(/data:image\/webp;base64,/g)).toHaveLength(2);
    expect(offline).not.toMatch(/\/icons\//);
  });
});
