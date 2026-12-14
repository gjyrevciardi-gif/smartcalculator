/*
 * Smart Calculator: decommissioning Service Worker (the replacement for the original sw.js)
 *
 * This file is published at the same URL as the original worker
 * (https://gjyrevciardi-gif.github.io/smartcalculator/sw.js). Phones that still have the
 * calculator installed check that URL for updates whenever the app is loaded while online. They
 * find this byte-different script, install it in place of the old worker (same registration,
 * same scope) and activate it immediately.
 *
 * After it activates, this worker:
 *   1. Deletes the calculator's own caches only. Those are the caches named
 *      "smartcalculator-pwa-*", which covers v1-v11. Every other cache on the shared
 *      gjyrevciardi-gif.github.io origin is left alone.
 *   2. Takes control of every open calculator window and reloads it, so a calculator that is
 *      already on screen switches to "Application unavailable." without anyone touching it.
 *      Windows run by the old worker move over automatically when this one activates, and
 *      clients.claim() also picks up any window that had no worker. The reload uses
 *      WindowClient.navigate (Safari / iOS 16+, Chrome, Firefox). On older browsers the
 *      switch happens at the next launch.
 *   3. Answers every page load inside its scope with the "Application unavailable." page,
 *      generated right here with no cache and no network. The calculator can't come back
 *      online, offline, or if GitHub Pages is taken down later. Any other request inside the
 *      scope gets "410 Gone". Requests outside the scope (other apps, other sites) are never
 *      intercepted.
 *
 * It deliberately does NOT touch localStorage / IndexedDB / cookies (a worker cannot reach
 * localStorage anyway), other apps' Service Workers, or anything outside its own scope.
 */
'use strict';

var DECOMMISSION_ID = 'smartcalculator-decommission-2026-12-14';

// Every cache the calculator ever created starts with this prefix
// (smartcalculator-pwa-v1 ... smartcalculator-pwa-v11 in the git history).
var CALCULATOR_CACHE_PREFIX = 'smartcalculator-pwa-';

// Query parameter added when reloading open windows. A URL that differs from the current one
// forces a real navigation (and so a fetch through this worker) on every engine.
var RELOAD_MARKER = 'app-unavailable';

var PAGE_HTML = "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<meta name=\"robots\" content=\"noindex\">\n<meta name=\"theme-color\" content=\"#000000\">\n<title>Application unavailable</title>\n<style>\n  html { height: 100%; background: #000; }\n  body {\n    box-sizing: border-box;\n    min-height: 100%;\n    min-height: 100vh;\n    margin: 0;\n    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);\n    display: flex;\n    align-items: center;\n    justify-content: center;\n    background: #000;\n    color: #f5f5f7;\n    font: 600 22px/1.35 -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, Helvetica, Arial, sans-serif;\n    text-align: center;\n    -webkit-text-size-adjust: 100%;\n  }\n  h1 { font: inherit; margin: 0 24px; }\n</style>\n</head>\n<body>\n<main>\n  <h1>Application unavailable.</h1>\n</main>\n</body>\n</html>\n";

self.addEventListener('install', function (event) {
  // Do not wait for the old calculator pages to close: take over as soon as installed.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    deleteCalculatorCaches()
      .then(function () { return self.clients.claim(); })
      .then(reloadOpenCalculatorWindows)
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;

  // Leave everything outside this app's folder alone (other apps on the same origin,
  // cross-origin requests, etc.).
  if (!isInScope(request.url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(unavailablePage());
    // Repeat the cleanup on every page load. The old worker saves pages to its cache in the
    // background without waiting, so while it is being replaced it can re-create its cache
    // just after activation deleted it.
    event.waitUntil(deleteCalculatorCaches());
    return;
  }

  // Old calculator files (app.js, styles.css, ...) and anything else in the folder.
  event.respondWith(gone());
});

function isInScope(url) {
  return typeof url === 'string' && url.indexOf(self.registration.scope) === 0;
}

function deleteCalculatorCaches() {
  return caches.keys().then(function (names) {
    return Promise.all(names
      .filter(function (name) { return name.indexOf(CALCULATOR_CACHE_PREFIX) === 0; })
      .map(function (name) { return caches.delete(name); }));
  });
}

function reloadOpenCalculatorWindows() {
  // Without includeUncontrolled this lists only the windows this worker now controls,
  // which are by definition inside this scope. The scope check is a second guard.
  return self.clients.matchAll({ type: 'window' }).then(function (windows) {
    windows.forEach(function (client) {
      if (!isInScope(client.url) || typeof client.navigate !== 'function') return;
      try {
        // Not awaited on purpose. The navigation's own fetch waits for this activation to
        // finish, so waiting for it here would hold activation open on itself.
        client.navigate(markedUrl(client.url)).catch(function () {});
      } catch (e) { /* older engines: the switch happens at the next launch */ }
    });
  });
}

function markedUrl(url) {
  var u = new URL(url);
  u.hash = '';
  u.searchParams.set(RELOAD_MARKER, '1');
  return u.href;
}

function unavailablePage() {
  return new Response(PAGE_HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Decommissioned': DECOMMISSION_ID
    }
  });
}

function gone() {
  return new Response('', {
    status: 410,
    statusText: 'Gone',
    headers: { 'Cache-Control': 'no-store', 'X-Decommissioned': DECOMMISSION_ID }
  });
}
