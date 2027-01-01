/* Atlas phone app service worker: keeps the app shell available, and shows notifications from the PC. */
var CACHE = "atlas-m-87";
var SHELL = ["/m/", "/m/app.js", "/m/manifest.webmanifest", "/m/icon-192.png", "/shared/holo.js", "/shared/atlas-client.js", "/shared/connections-ui.js", "/shared/voice.js", "/shared/listen.js", "/shared/reservations-ui.js", "/shared/attach.js", "/shared/pages.js", "/shared/days-ui.js", "/shared/views.js", "/shared/views.css", "/shared/sandbox.js", "/shared/sandbox.css", "/shared/desk.js", "/shared/desk.css", "/shared/stack.js", "/shared/stack.css"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.indexOf("/api/") === 0) return;
  // Network first, but give up after 4 seconds so a slow connection falls back to the saved copy.
  var timeout = new Promise(function (_, no) { setTimeout(function () { no(new Error("slow")); }, 4000); });
  e.respondWith(Promise.race([fetch(req, { cache: "no-cache" }), timeout]).then(function (res) {
    if (res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () { return caches.match(req).then(function (hit) { return hit || caches.match("/m/"); }); }));
});

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Atlas", {
    body: d.body || "",
    tag: d.pingId || "atlas",
    renotify: true,
    icon: "/m/icon-192.png",
    data: { url: d.url || "/m/", pingId: d.pingId || null },
    actions: (d.actions || []).slice(0, 2).map(function (a) { return { action: a, title: a }; })
  }));
});

self.addEventListener("notificationclick", function (e) {
  var n = e.notification, data = n.data || {};
  n.close();
  function openApp() {
    return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) { if (list[i].url.indexOf("/m/") >= 0 && "focus" in list[i]) return list[i].focus(); }
      return self.clients.openWindow(data.url || "/m/");
    });
  }
  if (e.action && data.pingId) {
    e.waitUntil(fetch("/api/pings/" + data.pingId + "/answer", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ choice: e.action })
    }).then(function (r) { if (!r.ok && r.status !== 409) return openApp(); }).catch(openApp));
  } else {
    e.waitUntil(openApp());
  }
});
