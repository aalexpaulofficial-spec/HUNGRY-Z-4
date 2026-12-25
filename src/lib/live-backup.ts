/**
 * Keeps a page right when its live connection drops, which happens on weak mobile data and some campus networks.
 * Reloads when the page is seen again or the internet is back, now and then while the connection works, and often while it
 * is down. Nothing is loaded while the page is hidden or offline.
 */
export function liveBackup(reload: () => void, { liveMs = 60_000, downMs = 10_000 } = {}) {
  let live = false;
  let last = Date.now();
  const run = () => {
    if (document.visibilityState !== "visible" || navigator.onLine === false) return;
    last = Date.now();
    reload();
  };
  const timer = window.setInterval(() => { if (Date.now() - last >= (live ? liveMs : downMs)) run(); }, 5_000);
  document.addEventListener("visibilitychange", run);
  window.addEventListener("online", run);
  return {
    /** Give this to the channel's subscribe(). */
    status: (status: string) => { live = status === "SUBSCRIBED"; if (live) run(); },
    stop: () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("online", run);
    },
  };
}
