import { isLegalPath } from "@/content/legal";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  useLocation,
  createRootRouteWithContext,
  HeadContent,
  Scripts,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { finishAppLaunch } from "../lib/app-launch";
import { BackProvider, BackButton } from "../lib/back-nav";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { isStandaloneApp, markAppInstalled } from "../lib/pwa-install";
import { GlobalLoadingScreen } from "../components/foodexa/GlobalLoadingScreen";
import { OfflineNotice } from "../components/foodexa/OfflineNotice";
import { inWrongLoginArea } from "@/lib/login-area";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              reset();
              window.location.reload();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

const homeScreenApp = (matches: readonly { pathname: string; search: unknown }[]) => {
  const page = matches[matches.length - 1];
  const path = page?.pathname.replace(/\/$/, "") ?? "";
  if (path === "/install/staff" || (path === "/canteen" && (page?.search as { login?: string }).login === "staff")) return { name: "HUNGRY Z Staff", icon: "/icons/staff-192.png" };
  if (path === "/install/canteen" || path === "/canteen") return { name: "HUNGRY Z Canteen", icon: "/icons/canteen-192.png" };
  return { name: "HUNGRY Z", icon: "/hungryz-icon-192.png" };
};

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // iPhones take the name and icon of an installed app from these two tags, not from the web manifest.
  head: ({ matches }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: homeScreenApp(matches).name },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { title: "HUNGRY Z — Smart Campus Food Ordering by FLAMESONE" },
      {
        name: "description",
        content:
          "HUNGRY Z, a FLAMESONE product — smart campus food ordering with ₹0 platform fee on every order.",
      },
      { name: "author", content: "FLAMESONE" },
      { name: "publisher", content: "FLAMESONE" },
      { name: "application-name", content: "HUNGRY Z" },
      { property: "og:site_name", content: "HUNGRY Z — A FLAMESONE Product" },
      { name: "theme-color", content: "#050505" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Aclonica&family=Manrope:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Poppins:wght@400;500;600;700;800&family=Noto+Sans+Devanagari:wght@400;500;600;700;800&family=Noto+Sans+Kannada:wght@400;500;600;700;800&family=Noto+Sans+Tamil:wght@400;500;600;700;800&family=Noto+Sans+Malayalam:wght@400;500;600;700;800&family=Raleway:wght@700&family=Roboto:wght@400;500;700;900&family=Sora:wght@400;600;700;800&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/hungryz-icon-192.png", type: "image/png", sizes: "192x192" },
      { rel: "apple-touch-icon", href: homeScreenApp(matches).icon },
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script>{`try { var hungryPath = location.pathname; var hungryUserPage = /^\\/(?:app|auth|reset-password|event-token|privacy|terms)(?:\\/|$)/.test(hungryPath); var hungryCanteenApp = /^\\/canteen(?:\\/|$)/.test(hungryPath); var hungryInstallPage = /^\\/install\\/(?:canteen|staff)$/.test(hungryPath); var hungryCanteenLaunch = hungryCanteenApp && /^(?:canteen|staff)$/.test(new URLSearchParams(location.search).get("hungry_app") || ""); var hungryStandalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; var hungryThemeKey = hungryCanteenApp ? "hungry-canteen-theme" : "hungry-theme"; if (hungryStandalone && (hungryPath === "/" || (/^\\/(?:app|auth)(?:\\/|$)/.test(hungryPath) && !sessionStorage.getItem("hungry:launched")))) { document.documentElement.dataset.appLaunch = "on"; var hungryLogo = document.createElement("link"); hungryLogo.rel = "preload"; hungryLogo.as = "image"; hungryLogo.href = "/hungryz-splash-logo.webp"; document.head.append(hungryLogo); if (hungryPath !== "/") sessionStorage.setItem("hungry:launched", "1"); } if (hungryPath === "/") { document.documentElement.dataset.theme = "dark"; } else if (hungryUserPage) { document.documentElement.dataset.theme = "light"; document.querySelector('meta[name="theme-color"]')?.setAttribute("content", document.documentElement.dataset.appLaunch ? "#ffffff" : "#d92400"); } else if (hungryInstallPage) { document.documentElement.dataset.theme = "dark"; localStorage.setItem("hungry-theme", "dark"); } else if (hungryCanteenLaunch || (hungryStandalone && hungryCanteenApp)) { document.documentElement.dataset.theme = "light"; localStorage.setItem("hungry-canteen-theme", "light"); document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#ffffff"); } else { var hungryTheme = localStorage.getItem(hungryThemeKey); if (hungryTheme === "light" || hungryTheme === "dark") document.documentElement.dataset.theme = hungryTheme; else if (/^\\/canteen(?:\\/|$)/.test(hungryPath)) document.documentElement.dataset.theme = "light"; } } catch {}`}</script>
        {/* Capture Chrome's one-shot install event before the hydrated app bundle loads. */}
        <script src="/pwa-install-capture.js" />
      </head>
      <body>
        {/* Launch screen of the installed app. Hidden everywhere else (see app-launch.ts). */}
        <div className="hz-app-splash" aria-hidden="true"><i /><p data-no-translate>A <b>FLAMESONE</b> Product</p></div>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

let bundleReloadAttempted = false;

function RootComponent() {
  return <FullSiteRootComponent />;
}

function FullSiteRootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { pathname, searchStr } = useLocation();
  const routerLoading = useRouterState({ select: (state) => state.isLoading });
  const [showRouteLoader, setShowRouteLoader] = useState(false);
  const appFromUrl = new URLSearchParams(searchStr).get("hungry_app");
  const hasAppLaunchMarker = appFromUrl === "student" || appFromUrl === "canteen" || appFromUrl === "staff";
  const [standaloneApp, setStandaloneApp] = useState(false);
  const studentAppContext = pathname === "/app" || pathname.startsWith("/app/") || pathname === "/auth" || pathname === "/reset-password" || pathname.startsWith("/event-token");
  const loadingTone = studentAppContext ? "student" : pathname === "/canteen" || pathname.startsWith("/canteen/") || pathname === "/register-canteen" ? "canteen" : "website";

  // Admin has its own login, which is chosen when a page loads.
  useEffect(() => { if (inWrongLoginArea()) window.location.reload(); }, [pathname]);

  useEffect(() => {
    const recoverFromStaleBundle = (event: Event) => {
      event.preventDefault();
      if (bundleReloadAttempted) return;
      bundleReloadAttempted = true;
      try {
        const key = "hungry:last-bundle-reload";
        const lastAttempt = Number(window.sessionStorage.getItem(key) ?? 0);
        if (Date.now() - lastAttempt < 30_000) return;
        window.sessionStorage.setItem(key, String(Date.now()));
      } catch {
        // Reload recovery should still work if storage is disabled.
      }
      window.location.reload();
    };
    window.addEventListener("vite:preloadError", recoverFromStaleBundle);
    return () => window.removeEventListener("vite:preloadError", recoverFromStaleBundle);
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadedForUpdate = false;
    const onControllerChange = () => {
      if (!hadController || reloadedForUpdate) return;
      reloadedForUpdate = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    // Keep the canteen dashboard ready for Offline POS, even after a first visit.
    if (window.location.pathname === "/canteen" && navigator.onLine) {
      void navigator.serviceWorker.ready.then((registration) => window.setTimeout(() => {
        const urls = performance.getEntriesByType("resource").map((entry) => new URL(entry.name)).filter((url) => url.origin === window.location.origin).map((url) => url.pathname);
        registration.active?.postMessage({ type: "HUNGRYZ_KEEP_CANTEEN", urls: [...new Set(urls)] });
      }, 4000)).catch(() => undefined);
    }
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  useEffect(() => {
    const standalone = isStandaloneApp();
    setStandaloneApp(standalone);
    const app = appFromUrl;
    if (standalone && (app === "student" || app === "canteen" || app === "staff")) {
      markAppInstalled(app, true);
      if (app !== "student") {
        document.documentElement.dataset.theme = "light";
        try { window.localStorage.setItem("hungry-canteen-theme", "light"); } catch { /* Use the boot-time white theme if storage is unavailable. */ }
      }
      const themeColor = app === "student" && !document.documentElement.dataset.appLaunch ? "#d92400" : "#ffffff";
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColor);
    }
  }, [appFromUrl, hasAppLaunchMarker]);

  // Installed app launch: keep the white splash until the first screen is ready, then fade it out.
  const routerLoadingRef = useRef(routerLoading);
  routerLoadingRef.current = routerLoading;
  useEffect(() => finishAppLaunch(() => !routerLoadingRef.current), []);

  // Customer pages and the landing page have one look only. Show them in it without changing the theme saved for the
  // website or the canteen dashboard, and put that theme back when leaving.
  const singleThemePage = studentAppContext || isLegalPath(pathname);
  const fixedTheme = singleThemePage ? "light" : pathname === "/" ? "dark" : null;
  useEffect(() => {
    if (!fixedTheme) return;
    const root = document.documentElement;
    root.dataset.theme = fixedTheme;
    const keep = new MutationObserver(() => { if (root.dataset.theme !== fixedTheme) root.dataset.theme = fixedTheme; });
    keep.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", fixedTheme === "dark" ? "#050505" : root.dataset.appLaunch ? "#ffffff" : "#d92400");
    return () => {
      keep.disconnect();
      // Same rule as the boot script: the canteen dashboard starts white, the website starts dark.
      const canteenApp = /^\/canteen(?:\/|$)/.test(window.location.pathname);
      let saved: string | null = null;
      try { saved = window.localStorage.getItem(canteenApp ? "hungry-canteen-theme" : "hungry-theme"); } catch { /* Use the default. */ }
      root.dataset.theme = saved === "light" || saved === "dark" ? saved : canteenApp ? "light" : "dark";
    };
  }, [fixedTheme]);

  useEffect(() => {
    if (!routerLoading) {
      setShowRouteLoader(false);
      return;
    }
    const timer = window.setTimeout(() => setShowRouteLoader(true), 140);
    return () => window.clearTimeout(timer);
  }, [routerLoading]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <BackProvider disabled={standaloneApp && !isLegalPath(pathname)}>
        {pathname !== "/canteen" && <BackButton />}
        <Outlet />
        {/^\/(app|canteen|admin)(\/|$)/.test(pathname) && <OfflineNotice />}
        <GlobalLoadingScreen overlay tone={loadingTone} visible={showRouteLoader} />
      </BackProvider>
    </QueryClientProvider>
  );
}
