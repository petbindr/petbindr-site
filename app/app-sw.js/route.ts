// /app-sw.js: the service worker for petbindr.com/app (app/app/swSource.ts). Made once
// per build: its version changes with every deploy, so browsers take the new one.
import { serviceWorkerSource } from "../app/swSource";

export const dynamic = "force-static";

const VERSION = `${(process.env.VERCEL_GIT_COMMIT_SHA || "local").slice(0, 12)}-${Date.now().toString(36)}`;

export function GET() {
  return new Response(serviceWorkerSource(VERSION), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      // Always checked with the server, so a new deploy's worker is found
      "Cache-Control": "no-cache, max-age=0",
    },
  });
}
