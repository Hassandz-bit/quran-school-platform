const SHELL_CACHE = "quranos-shell-v6";
const RUNTIME_CACHE = "quranos-runtime-v6";
const APP_SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/apple-touch-icon.png?v=3d-2",
  "/quranos-emblem.svg?v=3d-2",
  "/pwa-icon-192.svg", // Already-open clients.
  "/pwa-icon-192.svg?v=3d-2",
  "/pwa-icon.svg?v=3d-2",
  "/pwa-icon-maskable.svg?v=3d-2",
];

async function precacheAppShell() {
  const cache = await caches.open(SHELL_CACHE);
  // Refresh the HTML and manifest even when an earlier release is in the HTTP cache.
  await cache.addAll(APP_SHELL.map(path =>
    new Request(new URL(path, self.registration.scope), { cache: "reload" })
  ));

  // Vite emits the complete production asset graph, including lazy-loaded
  // route chunks. Cache only executable app assets; large public files remain
  // runtime/on-demand so a Quran PDF is not forced onto every device.
  const manifestResponse = await fetch("/asset-manifest.json", { cache: "no-store" });
  if (!manifestResponse.ok) {
    throw new Error("quranos_asset_manifest_unavailable");
  }

  const manifest = await manifestResponse.json();
  const assets = new Set(["/asset-manifest.json"]);
  for (const entry of Object.values(manifest)) {
    if (!entry || typeof entry !== "object") continue;
    const files = [entry.file, ...(Array.isArray(entry.css) ? entry.css : []), ...(Array.isArray(entry.assets) ? entry.assets : [])];
    for (const file of files) {
      if (typeof file !== "string" || !/\.(?:m?js|css|woff2?|ttf|otf|svg)$/i.test(file)) continue;
      const assetUrl = new URL(file, self.registration.scope);
      if (assetUrl.origin === self.location.origin) assets.add(assetUrl.href);
    }
  }

  await cache.addAll([...assets]);
}

self.addEventListener("install", event => {
  event.waitUntil(precacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => /^quranos-(shell|runtime)-v\d+$/.test(key) && key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then(cache => cache.put("/index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  if (["script", "style", "font", "image"].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;
        return fetch(request).then(response => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(RUNTIME_CACHE).then(cache => cache.put(request, copy));
          }
          return response;
        });
      })
    );
  }
});

function boundedPushText(value, fallback, maxLength) {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, maxLength)
    : fallback;
}

function safeParentNotificationUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "/parent";

  try {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin) return "/parent";
    if (url.pathname === "/notifications" && !url.search && !url.hash) return "/notifications";
    if (url.pathname !== "/parent" && !url.pathname.startsWith("/parent/")) return "/parent";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/parent";
  }
}

self.addEventListener("push", event => {
  let payload = {};
  try {
    const decoded = event.data ? event.data.json() : {};
    payload = decoded && typeof decoded === "object" && !Array.isArray(decoded) ? decoded : {};
  } catch {
    payload = {};
  }

  const title = boundedPushText(payload.title, "إشعار من المدرسة", 80);
  const body = boundedPushText(
    payload.body,
    "لديك تحديث جديد. افتح المنصة للاطلاع عليه.",
    240
  );
  const url = safeParentNotificationUrl(payload.url);
  const tag = boundedPushText(payload.tag, "", 120);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      silent: payload.silent === true,
      dir: "rtl",
      lang: "ar",
      icon: "/pwa-icon-192.svg?v=3d-2",
      ...(tag ? { tag } : {}),
      data: { url },
    })
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetPath = safeParentNotificationUrl(event.notification.data?.url);
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async clientList => {
        for (const client of clientList) {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin !== self.location.origin) continue;

          if ("navigate" in client) {
            await client.navigate(targetUrl);
          }
          if ("focus" in client) {
            return client.focus();
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
