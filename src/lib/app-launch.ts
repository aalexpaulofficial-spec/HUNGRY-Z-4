/** The white launch screen of the installed customer app. The boot script in __root.tsx turns it on
 *  before the first paint with <html data-app-launch>; the styles are in styles.css. */

let checkingSession = false;

/** The sign-in page is deciding between Welcome and Home; keep the splash up so neither flashes. */
export function setLaunchCheckingSession(checking: boolean) {
  checkingSession = checking;
}

const SHORTEST_MS = 900;
const LONGEST_MS = 8000;

export function finishAppLaunch(routeReady: () => boolean) {
  const root = document.documentElement;
  if (!root.dataset.appLaunch) return;
  let fade = 0;
  const timer = window.setInterval(() => {
    const elapsed = performance.now();
    const ready = routeReady() && !checkingSession && !document.querySelector(".hz-global-loading");
    if (elapsed < SHORTEST_MS || (!ready && elapsed < LONGEST_MS)) return;
    window.clearInterval(timer);
    root.dataset.appLaunch = "done";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#d92400");
    fade = window.setTimeout(() => { delete root.dataset.appLaunch; }, 420);
  }, 60);
  return () => { window.clearInterval(timer); window.clearTimeout(fade); };
}
