// The service worker for petbindr.com/app (list 75 #13), served at /app-sw.js
// (app/app-sw.js/route.ts) and registered with scope "/app" (webPush.ts). It shows the
// server's browser notifications (functions/src/webpush.js) and opens /app when one is
// tapped. It handles no requests: everything (Firebase, sign-in, /s) goes to the network.
//
// Plain JavaScript in a string, so it runs as is in the browser; scripts/service-worker-
// test.mts runs it in a stand-in for the browser.

export function serviceWorkerSource(version: string): string {
  return `// PetBindr /app service worker (app/app/swSource.ts)
"use strict";
const VERSION = ${JSON.stringify(version)};

self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });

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
