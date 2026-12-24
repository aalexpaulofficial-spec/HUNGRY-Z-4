(() => {
  const state = (window.__hungryPwaInstallState ??= { prompts: {} });
  if (state.captureInstalled) return;
  state.captureInstalled = true;

  // The student manifest normally starts at /auth. Some iOS/iPadOS install
  // paths can reopen the app identity URL at / instead, so route standalone
  // launches away from the public marketing page before it can be displayed.
  const standalone = window.matchMedia?.("(display-mode: standalone)")?.matches || navigator.standalone === true;
  if (standalone && window.location.pathname === "/") {
    window.location.replace("/auth?hungry_app=student");
  }

  // Start the worker before the hydrated UI so Chrome can assess installability early.
  if (window.isSecureContext && "serviceWorker" in navigator) {
    state.serviceWorkerReady = navigator.serviceWorker.register("/sw.js", { scope: "/" })
      .then((registration) => navigator.serviceWorker.ready.then(() => registration))
      .catch((error) => {
        state.serviceWorkerError = error instanceof Error ? error.message : String(error);
        window.dispatchEvent(new CustomEvent("hungry-pwa-worker-error"));
        return null;
      });
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    const manifest = document.querySelector('link[rel="manifest"]')?.href ?? "";
    const app = manifest.includes("manifest-student")
      ? "student"
      : manifest.includes("manifest-canteen")
        ? "canteen"
        : manifest.includes("manifest-staff")
          ? "staff"
          : null;
    if (!app) return;

    event.preventDefault();
    try {
      localStorage.removeItem(`hungry:pwa:installed:${app}`);
    } catch {
      // Keep prompt capture working when browser storage is blocked.
    }
    state.prompts[app] = event;
    window.dispatchEvent(new CustomEvent("hungry-pwa-install-prompt", { detail: { app } }));
  });
})();
