const CACHE = "cuentas-claras-v190"
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./privacy.html",
  "./data-policy.html",
  "./terms.html",
  "./contact.html",
  "./offline.html",
  "./src/css/base.css?v=v190",
  "./src/css/components.css?v=v190",
  "./src/css/pages.css?v=v190",
  "./src/css/theme-colors.css?v=v190",
  "./src/js/icons.js?v=v190",
  "./src/js/i18n.js?v=v190",
  "./src/js/storage.js?v=v190",
  "./src/js/migrations.js?v=v190",
  "./src/js/state.js?v=v190",
  "./src/js/calculations.js?v=v190",
  "./src/js/categories.js?v=v190",
  "./src/js/work.js?v=v190",
  "./src/js/payments.js?v=v190",
  "./src/js/bank.js?v=v190",
  "./src/js/local-data.js?v=v190",
  "./src/js/sync.js?v=v190",
  "./src/js/history.js?v=v190",
  "./src/js/recommendations.js?v=v190",
  "./src/js/render.js?v=v190",
  "./src/js/app.js?v=v190",
  "./src/js/theme-colors.js?v=v190",
];

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  event.respondWith(
    (req.mode === "navigate" ? fetch(req.url, { cache: "no-cache" }) : fetch(req))
      .then((res) => {
        if (req.url.startsWith(self.location.origin)) {
          const resClone = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, resClone));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          if (req.mode === "navigate") return caches.match("./offline.html");
          return new Response("", { status: 408, statusText: "Sin conexión" });
        })
      )
  );
});
