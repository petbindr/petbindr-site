// The service worker for petbindr.com/app (list 75 #13 and #14), served at /app-sw.js
// (app/app-sw.js/route.ts) and registered with scope "/app" (webPush.ts). Two jobs:
//
// 1. Notifications (#13): shows the server's browser notifications (functions/src/
//    webpush.js) and opens /app when one is tapped.
// 2. Opening /app with no signal (#14): keeps a copy of the /app page and the files it
//    loads (/_next/static, its icons and manifest). The page is fetched from the network
//    first, every time, so a new deploy replaces the copy; only with no signal is the copy
//    used, and Firestore's own saved copy (firebase.ts) then shows the data.
//
// What it never touches: anything not GET, any other site (Firebase, Google sign-in,
// Vercel Analytics), /api, the sitter link /s (outside its scope), and other pages. It
// never stores signed-in data: the /app page is the same for everyone (the data comes
// from Firestore in the browser), and only the files listed above are kept.
// Every deploy has a new VERSION: the new worker takes over, and the old copies are deleted.
//
// Plain JavaScript in a string, so it runs as is in the browser; scripts/service-worker-
// test.mts runs it in a stand-in for the browser.

export function serviceWorkerSource(version: string): string {
  return `// PetBindr /app service worker (app/app/swSource.ts)
"use strict";
const VERSION = ${JSON.stringify(version)};
const SHELL = "pb-shell-" + VERSION;
const FILES = "pb-files-" + VERSION;
const PAGE = "/app";

// "page": the /app page itself; "file": a file it loads; null: leave it to the browser
function kindOf(url, mode) {
  if (url.origin !== self.location.origin) return null;
  const p = url.pathname;
  if (mode === "navigate") return p === "/app" || p === "/app/" ? "page" : null;
  if (p.startsWith("/_next/static/")) return "file";
  if (p.startsWith("/app/icons/") || p === "/app.webmanifest" || p === "/logo.png" || p === "/icon") return "file";
  // The logo through Next's image resizer: only the site's own pictures
  if (p === "/_next/image" && (url.searchParams.get("url") || "").startsWith("/") && !(url.searchParams.get("url") || "").startsWith("//")) return "file";
  return null;
}

function keep(res) {
  return res && res.ok && res.type === "basic" && !res.redirected &&
    !/no-store|private/i.test(res.headers.get("Cache-Control") || "");
}

async function page(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    if (keep(res)) await cache.put(PAGE, res.clone());
    return res;
  } catch (error) {
    const saved = await cache.match(PAGE, { ignoreVary: true, ignoreSearch: true });
    if (saved) return saved;
    throw error;
  }
}

async function file(request) {
  const cache = await caches.open(FILES);
  const saved = await cache.match(request, { ignoreVary: true });
  if (saved) return saved;
  const res = await fetch(request);
  if (keep(res)) await cache.put(request, res.clone());
  return res;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    try {
      // The page and the files it starts with, so the first visit already works offline
      const res = await fetch(PAGE, { cache: "no-store" });
      if (keep(res)) {
        const html = await res.clone().text();
        await (await caches.open(SHELL)).put(PAGE, res);
        const files = [...new Set(html.match(/\\/_next\\/static\\/[^"'?#\\s\\\\)]+/g) || [])];
        const cache = await caches.open(FILES);
        await Promise.all(files.map((f) => cache.add(f).catch(() => {})));
      }
    } catch (error) { /* no signal: the copy is made on the next visit */ }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("pb-") && name !== SHELL && name !== FILES) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try { url = new URL(request.url); } catch (error) { return; }
  const kind = kindOf(url, request.mode);
  if (kind === "page") event.respondWith(page(request));
  else if (kind === "file") event.respondWith(file(request));
});

// Notifications: { title, body, tag, url } from functions/src/webpush.js
function openUrl(u) {
  return typeof u === "string" && (u === "/app" || u.startsWith("/app?") || u.startsWith("/app#")) ? u : "/app";
}

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (error) { data = {}; }
  const title = typeof data.title === "string" && data.title ? data.title.slice(0, 200) : "PetBindr";
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === "string" ? data.body.slice(0, 500) : "",
    tag: typeof data.tag === "string" ? data.tag : undefined,
    icon: "/app/icons/192",
    data: { url: openUrl(data.url) },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = openUrl(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of open) {
      if (new URL(client.url).pathname === "/app" && "focus" in client) return client.focus();
    }
    return self.clients.openWindow(target);
  })());
});
`;
}
