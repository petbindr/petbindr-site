// /s-sw.js: the service worker for the sitter link page /s (list 76 #8: its Emergency
// card opens with no signal after the page was loaded once). Same source as /app-sw.js
// (app/app/swSource.ts), page "/s", no notifications. Made once per build.
import { serviceWorkerSource } from "../app/swSource";

export const dynamic = "force-static";

const VERSION = `${(process.env.VERCEL_GIT_COMMIT_SHA || "local").slice(0, 12)}-${Date.now().toString(36)}`;

export function GET() {
  return new Response(serviceWorkerSource(VERSION, "/s"), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      // Always checked with the server, so a new deploy's worker is found
      "Cache-Control": "no-cache, max-age=0",
    },
  });
}
