const CACHE_PREFIX = "hungry-public-";
const CACHE_NAME = `${CACHE_PREFIX}v34`;
const SPLASH_LOGO = "/hungryz-splash-logo.webp";
const PRECACHE_URLS = [
  "/offline.html",
  "/manifest-student.webmanifest",
  "/manifest-canteen.webmanifest",
  "/manifest-staff.webmanifest",
  "/pwa-install-capture.js",
  "/HUNGRY%20Z%20Q%20LOGO.png",
  "/HUNGRY%20Z%20CANTEEN%20DAHSBOARD%20LOGO.png",
  "/social-youtube-email.png?v=1",
  "/icons/canteen-192.png",
  "/icons/canteen-512.png",
  "/icons/staff-192.png",
  "/icons/staff-512.png",
  "/icons/student-192.png",
  "/icons/student-512.png",
  SPLASH_LOGO,
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

// The app's typefaces come from Google Fonts. They are kept so offline screens look the same.
const FONT_CSS = "/__hungry-fonts.css";
const isFontRequest = (url) => url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com";
async function fontResponse(request, url) {
  const cache = await caches.open(CACHE_NAME);
  if (url.origin === "https://fonts.gstatic.com") {
    const saved = await cache.match(request);
    if (saved) return saved;
  }
  try {
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      await cache.put(request, response.clone());
      if (url.origin === "https://fonts.googleapis.com") await cache.put(FONT_CSS, response.clone());
    }
    return response;
  } catch {
    return (await cache.match(request)) || Response.error();
  }
}

// The dashboard asks for this once it has loaded, so Offline POS opens without internet from the very
// first visit. Only the public page shell and static files are stored, never account data.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "HUNGRYZ_KEEP_CANTEEN" || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const urls = event.data.urls.filter((value) => typeof value === "string" && value.startsWith("/assets/") && /\.(?:js|css|png|jpe?g|webp|svg|woff2?)$/i.test(value)).slice(0, 200);
    await Promise.allSettled(["/canteen", ...urls].map(async (path) => {
      if (path !== "/canteen" && await cache.match(path)) return;
      const response = await fetch(path);
      if (response.ok && response.type === "basic" && !response.redirected) await cache.put(path, response);
    }));
  })());
});

function isApplePush(subscription) {
  try { return new URL(subscription.endpoint).hostname.endsWith("push.apple.com"); } catch { return false; }
}

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let message = {};
    try { message = event.data?.json() ?? {}; }
    catch { message = { body: event.data?.text() ?? "" }; }
    const title = typeof message.title === "string" ? message.title : "HUNGRY Z";
    const options = {
      body: typeof message.body === "string" ? message.body : "You have a new update.",
      icon: "/icons/student-192.png",
      badge: "/icons/student-192.png",
      tag: typeof message.notificationId === "string" ? `hz-${message.notificationId}` : "hz-notification",
      renotify: false,
      vibrate: [200, 100, 200],
      data: { href: typeof message.href === "string" ? message.href : "/app" },
    };
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const foreground = windows.find((client) => client.visibilityState === "visible");
    if (foreground) {
      foreground.postMessage({ type: "HUNGRYZ_PUSH", notification: message });
      // The open app already shows this one. iPhones are the exception: iOS cancels the subscription of
      // an app that receives a push without showing it. The shared tag still keeps it to one notification.
      const subscription = await self.registration.pushManager.getSubscription().catch(() => null);
      if (!isApplePush(subscription)) return;
    }
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.href;
  let target = new URL("/app", self.location.origin);
  if (typeof path === "string" && path.startsWith("/") && !path.startsWith("//")) {
    const candidate = new URL(path, self.location.origin);
    if (candidate.origin === self.location.origin) target = candidate;
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // Reuse a window that already shows the same part of the app (customer, canteen or admin).
    const area = (href) => new URL(href).pathname.split("/")[1];
    const client = windows.find((item) => item.url.startsWith(self.location.origin) && area(item.url) === area(target.href));
    if (client) {
      try {
        const opened = await client.navigate(target.href);
        return await (opened ?? client).focus();
      } catch { /* A window this worker does not control can't be moved: open the order in a new one. */ }
    }
    return self.clients.openWindow(target.href);
  })());
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
    const subscription = event.newSubscription?.toJSON() ?? null;
    for (const client of windows) client.postMessage({ type: "HUNGRYZ_PUSH_SUBSCRIPTION_CHANGED", subscription });
  }));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (isFontRequest(url)) {
    event.respondWith(fontResponse(request, url));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname === FONT_CSS) {
    event.respondWith(caches.match(FONT_CSS).then((saved) => saved || new Response("", { headers: { "Content-Type": "text/css" } })));
    return;
  }
  if (/^\/(?:api|_server|_serverFn|server-fn)(?:\/|$)/i.test(url.pathname)) return;

  if (request.mode === "navigate") {
    const offlineResponse = async () => {
      const offline = await caches.match("/offline.html");
      if (!offline) return Response.error();
      return new Response(offline.body, {
        status: 503,
        statusText: "Offline",
        headers: { "Content-Type": "text/html; charset=utf-8", "X-HUNGRY-OFFLINE": "1" },
      });
    };
    // Cache only the static client-rendered canteen shell so an installed owner app
    // can start offline. Authenticated app HTML and all server data stay network-only.
    if (url.pathname === "/canteen") {
      event.respondWith((async () => {
        try {
          const response = await fetch(request);
          if (response.ok && response.type === "basic") {
            const cache = await caches.open(CACHE_NAME);
            await cache.put("/canteen", response.clone());
          }
          return response;
        } catch {
          return (await caches.match("/canteen")) || await offlineResponse();
        }
      })());
      return;
    }
    event.respondWith(fetch(request).catch(async () => {
      return offlineResponse();
    }));
    return;
  }

  // Cache only public static assets. Auth, API/server-function and other dynamic
  // responses have no asset destination/extension and are deliberately excluded.
  const isStaticAsset = ["script", "style", "image", "font"].includes(request.destination) ||
    /\.(?:js|css|png|jpe?g|webp|svg|ico|woff2?)$/i.test(url.pathname);
  if (!isStaticAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    // The launch logo comes from the phone, so the splash never waits for the network.
    if (url.pathname === SPLASH_LOGO) {
      const saved = await cache.match(request);
      if (saved) return saved;
    }
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") await cache.put(request, response.clone());
      return response;
    } catch {
      const cached = await cache.match(request);
      return cached || Response.error();
    }
  })());
});
