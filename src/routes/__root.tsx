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
import { BackProvider, BackButton } from "../lib/back-nav";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { isInstalledMobileStudentApp, isStandaloneApp, isStudentPwaInstalled, markAppInstalled } from "../lib/pwa-install";
import { GlobalLoadingScreen } from "../components/foodexa/GlobalLoadingScreen";
import { hasCompletedStudentIntro, MobileAppIntro } from "../components/foodexa/MobileAppIntro";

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

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "HUNGRY Z" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { title: "HUNGRY Z — Smart Campus Food Ordering" },
      {
        name: "description",
        content:
          "HUNGRY Z — smart campus food ordering with ₹0 platform fee on every order.",
      },
      { name: "author", content: "HUNGRY Z" },
      { name: "theme-color", content: "#050505" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700;800&family=Noto+Sans+Kannada:wght@400;500;600;700;800&family=Sora:wght@400;600;700;800&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/HUNGRY%20Z%20Q%20LOGO.png", type: "image/png", sizes: "1254x1254" },
      { rel: "apple-touch-icon", href: "/HUNGRY%20Z%20Q%20LOGO.png" },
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
        <script>{`try { var hungryPath = location.pathname; var hungryCanteenApp = /^\\/canteen(?:\\/|$)/.test(hungryPath); var hungryInstallPage = hungryPath === "/install/canteen"; var hungryCanteenLaunch = hungryCanteenApp && new URLSearchParams(location.search).get("hungry_app") === "canteen"; var hungryStandalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; var hungryThemeKey = hungryCanteenApp ? "hungry-canteen-theme" : "hungry-theme"; if (hungryInstallPage) { document.documentElement.dataset.theme = "dark"; localStorage.setItem("hungry-theme", "dark"); } else if (hungryCanteenLaunch || (hungryStandalone && hungryCanteenApp)) { document.documentElement.dataset.theme = "light"; localStorage.setItem("hungry-canteen-theme", "light"); document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#ffffff"); } else { var hungryTheme = localStorage.getItem(hungryThemeKey); if (hungryTheme === "light" || hungryTheme === "dark") document.documentElement.dataset.theme = hungryTheme; else if (/^\\/(?:app|canteen)(?:\\/|$)/.test(hungryPath)) document.documentElement.dataset.theme = "light"; } } catch {}`}</script>
        {/* Capture Chrome's one-shot install event before the hydrated app bundle loads. */}
        <script src="/pwa-install-capture.js" />
      </head>
      <body>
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
  const [showStudentIntro, setShowStudentIntro] = useState(false);
  const studentIntroDismissedRef = useRef(false);
  const appFromUrl = new URLSearchParams(searchStr).get("hungry_app");
  const hasAppLaunchMarker = appFromUrl === "student" || appFromUrl === "canteen";
  const [standaloneApp, setStandaloneApp] = useState(false);
  const studentAppContext = pathname === "/app" || pathname.startsWith("/app/") || (pathname === "/auth" && isInstalledMobileStudentApp());
  const loadingTone = studentAppContext ? "student" : pathname === "/canteen" || pathname.startsWith("/canteen/") ? "canteen" : "website";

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
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  useEffect(() => {
    const standalone = isStandaloneApp();
    setStandaloneApp(standalone);
    const app = appFromUrl;
    if (standalone && (app === "student" || app === "canteen")) {
      markAppInstalled(app, true);
      if (app === "canteen") {
        document.documentElement.dataset.theme = "light";
        try { window.localStorage.setItem("hungry-canteen-theme", "light"); } catch { /* Use the boot-time white theme if storage is unavailable. */ }
      }
      const themeColor = app === "student" ? "#e60012" : "#ffffff";
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColor);
    }
  }, [appFromUrl, hasAppLaunchMarker]);

  useEffect(() => {
    const studentPwaLaunch = appFromUrl === "student" || (pathname === "/auth" && isStudentPwaInstalled());
    if (
      pathname === "/auth" &&
      studentPwaLaunch &&
      isInstalledMobileStudentApp() &&
      !studentIntroDismissedRef.current &&
      !hasCompletedStudentIntro()
    ) {
      setShowStudentIntro(true);
    }
  }, [appFromUrl, pathname]);

  useEffect(() => {
    const replayIntroAfterLogout = () => {
      studentIntroDismissedRef.current = false;
      if (isInstalledMobileStudentApp()) setShowStudentIntro(true);
    };
    const returnToStudentIntro = () => {
      studentIntroDismissedRef.current = false;
      if (isInstalledMobileStudentApp()) setShowStudentIntro(true);
    };
    window.addEventListener("hungry:student-intro:reset", replayIntroAfterLogout);
    window.addEventListener("hungry:student-intro:return", returnToStudentIntro);
    return () => {
      window.removeEventListener("hungry:student-intro:reset", replayIntroAfterLogout);
      window.removeEventListener("hungry:student-intro:return", returnToStudentIntro);
    };
  }, []);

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
      <BackProvider disabled={standaloneApp && pathname !== "/privacy" && pathname !== "/terms"}>
        {pathname !== "/canteen" && <BackButton />}
        <Outlet />
        <GlobalLoadingScreen overlay tone={loadingTone} visible={showRouteLoader} />
        {showStudentIntro && <MobileAppIntro onContinue={() => {
          studentIntroDismissedRef.current = true;
          setShowStudentIntro(false);
        }} />}
      </BackProvider>
    </QueryClientProvider>
  );
}
