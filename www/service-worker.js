const CACHE = "mess-manager-shell-v22";
const SUPABASE_SCRIPT = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js";
const SUPABASE_ORIGIN = "https://cdn.jsdelivr.net";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./styles/00-foundation.css",
  "./styles/10-components.css",
  "./styles/20-utilities.css",
  "./manifest.webmanifest",
  "./icons/mess-logo.svg",
  "./cloud-sync.js",
  "./native-share.js",
  "./app.js",
  "./app-modules/00-core.js",
  "./app-modules/10-ledger.js",
  "./app-modules/20-cloud-sync.js",
  "./app-modules/21-cloud-ui.js",
  "./app-modules/22-cloud-permissions.js",
  "./app-modules/30-settings.js",
  "./app-modules/40-statements.js",
  "./app-modules/50-bootstrap.js",
  "./cloud-retry.js",
  "./register-service-worker.js"
];

const APP_ORIGIN = self.location.origin;
const STATIC_PATHS = new Set(ASSETS.map(path => new URL(path, self.registration.scope).pathname));

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(async cache => {
        await cache.addAll(ASSETS);
        try { await cache.add(SUPABASE_SCRIPT); } catch (error) { console.warn("Supabase offline cache unavailable", error); }
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;

  // Only handle safe, same-origin GET requests. Never cache Supabase,
  // authentication, storage, realtime, or any third-party response.
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin === SUPABASE_ORIGIN && url.href === SUPABASE_SCRIPT) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(SUPABASE_SCRIPT);
      if (cached) return cached;
      const response = await fetch(request);
      if (response && response.ok) await cache.put(SUPABASE_SCRIPT, response.clone());
      return response;
    })());
    return;
  }
  if (url.origin !== APP_ORIGIN) return;

  const isAppNavigation = request.mode === "navigate";
  const isKnownStaticAsset = STATIC_PATHS.has(url.pathname);

  // Let all dynamic/API requests pass directly to the network.
  if (!isAppNavigation && !isKnownStaticAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);

    if (isAppNavigation) {
      // Prefer the installed app shell immediately. The next service-worker
      // install refreshes this cache, so navigation never depends on network.
      const cachedShell = await cache.match("./index.html");
      if (cachedShell) return cachedShell;
      try {
        const response = await fetch(request);
        if (response && response.ok) return response;
        throw new Error("Navigation request failed");
      } catch {
        return Response.error();
      }
    }

    const cached = await cache.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === "basic") {
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return Response.error();
    }
  })());
});
