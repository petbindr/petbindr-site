// Opening with no signal (list 76 #8): the service worker (swSource.ts) keeps the files
// it sees fetched, but on the first visit some load before it's in control. Once it is,
// the page loads the screens it may need offline (`warm`: for /app the pet page, which
// holds the Emergency card) and sends the worker the addresses of every build file
// loaded so far, which it fetches if it hasn't kept them. Production only: in `next dev`
// there's no worker.

/** The site's own build files among loaded addresses, each once (what the worker keeps) */
export function buildFiles(urls: readonly string[], origin: string): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    try {
      const url = new URL(u, origin);
      if (url.origin === origin && url.pathname.startsWith("/_next/static/")) out.add(url.origin + url.pathname);
    } catch { /* not an address */ }
  }
  return [...out];
}

/** Registers the page's worker (if not yet), loads `warm`, then sends "keep". Never throws. */
export async function keepForOffline(script: string, scope: string, warm: () => Promise<unknown>[] = () => []): Promise<void> {
  try {
    if (process.env.NODE_ENV !== "production" || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.register(script, { scope, updateViaCache: "none" });
    // In control of this page (the worker claims it when it activates)
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        const done = () => { navigator.serviceWorker.removeEventListener("controllerchange", done); resolve(); };
        navigator.serviceWorker.addEventListener("controllerchange", done);
        setTimeout(done, 30_000);
      });
    }
    const send = async () => {
      await Promise.allSettled(warm());
      const worker = navigator.serviceWorker.controller || reg.active;
      if (!worker) return;
      const loaded = performance.getEntriesByType("resource").map((e) => e.name);
      const scripts = [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>("script[src], link[href]")]
        .map((el) => ("src" in el && el.src) || ("href" in el && el.href) || "");
      worker.postMessage({ type: "keep", urls: buildFiles([...loaded, ...scripts], location.origin) });
    };
    await send();
    // After a deploy the old worker still controls the first visit: "keep" went to it, and the new
    // worker that takes over (deleting the old one's files) has only what the page named.
    // Each new worker in control gets the list again (review fl76 iii-2).
    navigator.serviceWorker.addEventListener("controllerchange", () => { void send().catch(() => {}); });
  } catch { /* the page works as before, only less of it offline */ }
}
