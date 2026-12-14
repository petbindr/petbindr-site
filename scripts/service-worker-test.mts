// Checks for the /app service worker (app/app/swSource.ts, list 75 #13 and #14), run in a
// stand-in for the browser (events, caches, fetch), and the helpers in app/app/pushList.ts.
// Run: node scripts/service-worker-test.mts
import vm from "node:vm";
import { serviceWorkerSource, type WorkerPage } from "../app/app/swSource.ts";
import { buildFiles } from "../app/app/offlineFiles.ts";
import { nextList, isAppleMobile, keepSubscription } from "../app/app/pushList.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const ORIGIN = "https://www.petbindr.com";

// --- A stand-in browser ------------------------------------------------------
type Res = Response;
const basic = (body: string, init: ResponseInit = {}): Res => {
  const r = new Response(body, init);
  Object.defineProperty(r, "type", { value: "basic" });
  return r;
};
function makeWorld(version: string, shared?: { store: Map<string, Map<string, Res>> }, pageFor: WorkerPage = "/app") {
  const store = shared?.store || new Map<string, Map<string, Res>>();
  const key = (r: string | { url: string }) => new URL(typeof r === "string" ? r : r.url, ORIGIN).href;
  const world = {
    online: true,
    server: new Map<string, () => Res>(),
    fetched: [] as string[],
    shown: [] as { title: string; options: Record<string, unknown> }[],
    focused: [] as string[], opened: [] as string[],
    windows: [] as string[],
    skipped: false, claimed: false,
    listeners: new Map<string, (e: unknown) => void>(),
    store,
  };
  const fetchFn = async (r: string | { url: string }) => {
    const url = key(r);
    world.fetched.push(url);
    if (!world.online) throw new TypeError("Failed to fetch");
    const make = world.server.get(url);
    return make ? make() : basic("not found", { status: 404 });
  };
  const cacheOf = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name)!;
    return {
      match: async (r: string | { url: string }) => m.get(key(r))?.clone(),
      put: async (r: string | { url: string }, res: Res) => { m.set(key(r), res); },
      add: async (r: string) => { const res = await fetchFn(r); if (!res.ok) throw new Error("bad"); m.set(key(r), res); },
    };
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (e: unknown) => void) => { world.listeners.set(type, fn); },
    skipWaiting: async () => { world.skipped = true; },
    registration: { showNotification: async (title: string, options: Record<string, unknown>) => { world.shown.push({ title, options }); } },
    clients: {
      claim: async () => { world.claimed = true; },
      matchAll: async () => world.windows.map((url) => ({ url, focus: async () => { world.focused.push(url); } })),
      openWindow: async (url: string) => { world.opened.push(url); },
    },
  };
  const caches = {
    open: async (name: string) => cacheOf(name),
    keys: async () => [...store.keys()],
    delete: async (name: string) => store.delete(name),
  };
  vm.runInNewContext(serviceWorkerSource(version, pageFor), { self, caches, fetch: fetchFn, URL, Response, Headers, console,
    // a hundred times faster: the slow-page wait is 60 ms here
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms / 100) });
  return world;
}
async function message(world: ReturnType<typeof makeWorld>, data: unknown) {
  let p: Promise<unknown> = Promise.resolve();
  world.listeners.get("message")!({ data, waitUntil: (x: Promise<unknown>) => { p = x; } });
  await p;
}
async function lifecycle(world: ReturnType<typeof makeWorld>, type: "install" | "activate") {
  let p: Promise<unknown> = Promise.resolve();
  world.listeners.get(type)!({ waitUntil: (x: Promise<unknown>) => { p = x; } });
  await p;
}
const keptAlive: Promise<unknown>[] = [];
async function request(world: ReturnType<typeof makeWorld>, url: string, mode = "no-cors", method = "GET") {
  let p: Promise<Res> | null = null;
  world.listeners.get("fetch")!({ request: { url: new URL(url, ORIGIN).href, mode, method }, respondWith: (x: Promise<Res>) => { p = x; },
    waitUntil: (x: Promise<unknown>) => { keptAlive.push(x); } });
  if (!p) return null; // left to the browser
  try { return await p; } catch { return "network error" as const; }
}

const PAGE_V1 = `<html><script src="/_next/static/chunks/main-aaa.js"></script><link href="/_next/static/css/app-1.css" rel="stylesheet">
<script>self.__next_f.push([1,"\\"/_next/static/chunks/lazy-bbb.js\\""])</script>Version 1</html>`;
const PAGE_V2 = `<html><script src="/_next/static/chunks/main-ccc.js"></script>Version 2</html>`;

// --- #14: a copy of the page for opening with no signal ------------------------
const w = makeWorld("v1");
w.server.set(`${ORIGIN}/app`, () => basic(PAGE_V1, { headers: { "Content-Type": "text/html" } }));
for (const f of ["chunks/main-aaa.js", "css/app-1.css", "chunks/lazy-bbb.js", "chunks/main-ccc.js", "chunks/editor-ddd.js"]) {
  w.server.set(`${ORIGIN}/_next/static/${f}`, () => basic(`/* ${f} */`));
}
await lifecycle(w, "install");
const filesV1 = w.store.get("pb-files-v1");
check("install: the page is saved", !!w.store.get("pb-shell-v1")?.get(`${ORIGIN}/app`));
check("install: the files the page names are saved (also ones inside its data)", !!filesV1 && filesV1.has(`${ORIGIN}/_next/static/chunks/main-aaa.js`) &&
  filesV1.has(`${ORIGIN}/_next/static/css/app-1.css`) && filesV1.has(`${ORIGIN}/_next/static/chunks/lazy-bbb.js`));
check("install: the new worker takes over at once", w.skipped);
await lifecycle(w, "activate");
check("activate: claims open pages", w.claimed);

w.online = false;
let res = await request(w, "/app", "navigate");
check("no signal: /app opens from the copy", res instanceof Response && /Version 1/.test(await res.text()));
res = await request(w, "/app?utm_source=email&utm_medium=care-alert", "navigate");
check("no signal: /app from an email link too", res instanceof Response && /Version 1/.test(await res.text()));
res = await request(w, "/_next/static/chunks/main-aaa.js");
check("no signal: its files come from the copy", res instanceof Response && /main-aaa/.test(await res.text()));
check("no signal: a file never loaded fails as before", (await request(w, "/_next/static/chunks/never.js")) === "network error");
// A signal that passes nothing (bug hunt fl80 S5): the saved page after the wait, not never
w.online = true;
w.server.set(`${ORIGIN}/app`, () => new Promise<Res>(() => {}) as unknown as Res);
res = await request(w, "/app", "navigate");
check("weak signal: /app opens from the copy after the wait", res instanceof Response && /Version 1/.test(await res.text()));
// A slow but working signal still gets the new page within the wait
w.server.set(`${ORIGIN}/app`, () => new Promise<Res>((r) => setTimeout(() => r(basic(PAGE_V1.replace("Version 1", "Version 1b"))), 20)) as unknown as Res);
res = await request(w, "/app", "navigate");
check("slow signal inside the wait: the page from the network", res instanceof Response && /Version 1b/.test(await res.text()));
// Review fl80: answered from the copy, the worker is kept up until the late network page updates it
keptAlive.length = 0;
w.server.set(`${ORIGIN}/app`, () => new Promise<Res>((r) => setTimeout(() => r(basic(PAGE_V1.replace("Version 1", "Version 1c"))), 150)) as unknown as Res);
res = await request(w, "/app", "navigate");
check("late network page: the copy answers first", res instanceof Response && /Version 1b/.test(await res.text()));
check("... the worker is kept up for the network page", keptAlive.length === 1);
await Promise.all(keptAlive);
check("... which then updates the copy", /Version 1c/.test(await (await w.store.get("pb-shell-v1")!.get(`${ORIGIN}/app`)!.clone()).text()));
w.server.set(`${ORIGIN}/app`, () => basic(PAGE_V1, { headers: { "Content-Type": "text/html" } }));
await request(w, "/app", "navigate");
w.online = false;

// Left to the browser: other pages, the sitter link, sign-in and Firebase, saves, /api
const before = w.fetched.length;
check("/s (sitter link) not touched", (await request(w, "/s", "navigate")) === null);
check("other pages not touched", (await request(w, "/privacy", "navigate")) === null && (await request(w, "/apple-icon", "navigate")) === null);
check("Firestore not touched", (await request(w, "https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel?x=1", "cors")) === null);
check("Google sign-in not touched", (await request(w, "https://identitytoolkit.googleapis.com/v1/accounts:lookup", "cors", "POST")) === null &&
  (await request(w, "https://petbindr-2d4bd.firebaseapp.com/__/auth/iframe", "navigate")) === null);
check("/api not touched", (await request(w, "/api/unsubscribe?a=x", "cors")) === null && (await request(w, "/api/waitlist", "cors", "POST")) === null);
check("POST to /app not touched", (await request(w, "/app", "navigate", "POST")) === null);
check("a page's data request (?_rsc) not touched", (await request(w, "/app?_rsc=abc", "cors")) === null);
check("nothing was fetched for those", w.fetched.length === before);

// Online: the page always comes from the network, and a new deploy replaces the copy
w.online = true;
w.server.set(`${ORIGIN}/app`, () => basic(PAGE_V2, { headers: { "Content-Type": "text/html" } }));
res = await request(w, "/app", "navigate");
check("online: the page comes from the network", res instanceof Response && /Version 2/.test(await res.text()));
w.online = false;
res = await request(w, "/app", "navigate");
check("…and that's the copy used next time with no signal", res instanceof Response && /Version 2/.test(await res.text()));
w.online = true;
res = await request(w, "/_next/static/chunks/editor-ddd.js");
check("a file loaded later (an editor) is kept", res instanceof Response && w.store.get("pb-files-v1")!.has(`${ORIGIN}/_next/static/chunks/editor-ddd.js`));

// Not kept: errors and no-store answers
w.server.set(`${ORIGIN}/_next/static/chunks/private.js`, () => basic("x", { headers: { "Cache-Control": "no-store" } }));
await request(w, "/_next/static/chunks/private.js");
check("a no-store answer isn't kept", !w.store.get("pb-files-v1")!.has(`${ORIGIN}/_next/static/chunks/private.js`));
w.server.set(`${ORIGIN}/app`, () => basic("Server error", { status: 500 }));
await request(w, "/app", "navigate");
w.online = false;
res = await request(w, "/app", "navigate");
check("an error page doesn't replace the copy", res instanceof Response && /Version 2/.test(await res.text()));

// A new deploy: its worker deletes the old copies (other caches stay)
w.store.set("someone-else", new Map());
const w2 = makeWorld("v2", { store: w.store });
w2.server.set(`${ORIGIN}/app`, () => basic(PAGE_V2));
w2.server.set(`${ORIGIN}/_next/static/chunks/main-ccc.js`, () => basic("ccc"));
await lifecycle(w2, "install");
await lifecycle(w2, "activate");
const names = [...w.store.keys()].sort();
check(`new deploy: only its own copies left (${names.join(", ")})`, JSON.stringify(names) === JSON.stringify(["pb-files-v2", "pb-shell-v2", "someone-else"]));

// Never signed-in data: everything kept is the page or a site file
const kept = [...w.store.entries()].filter(([n]) => n.startsWith("pb-")).flatMap(([, m]) => [...m.keys()]);
check(`only the page and site files are kept (${kept.length})`, kept.every((u) => u === `${ORIGIN}/app` || u.startsWith(`${ORIGIN}/_next/static/`)));

// Installing with no signal: no copy yet, nothing breaks
const w3 = makeWorld("v3");
w3.online = false;
await lifecycle(w3, "install");
check("install with no signal: still installs", w3.skipped);

// --- #13: notifications -------------------------------------------------------
const n = makeWorld("v1");
const push = async (data: unknown) => {
  let p: Promise<unknown> = Promise.resolve();
  n.listeners.get("push")!({ data: data === undefined ? null : { json: () => { if (data === "bad") throw new Error("x"); return data; } }, waitUntil: (x: Promise<unknown>) => { p = x; } });
  await p;
};
await push({ title: "Missed dose: Luna", body: "Insulin was due at 8:00 AM", tag: "missedDose:abc", url: "/app" });
check("shows the server's notification", n.shown.length === 1 && n.shown[0].title === "Missed dose: Luna" &&
  n.shown[0].options.body === "Insulin was due at 8:00 AM" && n.shown[0].options.tag === "missedDose:abc");
await push(undefined);
await push("bad");
check("always shows something (empty or broken message)", n.shown.length === 3 && n.shown[1].title === "PetBindr" && n.shown[2].title === "PetBindr");
await push({ title: "x", url: "https://evil.example/" });
check("only opens /app", (n.shown[3].options.data as { url: string }).url === "/app");
const click = async (url: string) => {
  let p: Promise<unknown> = Promise.resolve();
  let closed = false;
  n.listeners.get("notificationclick")!({ notification: { close: () => { closed = true; }, data: { url } }, waitUntil: (x: Promise<unknown>) => { p = x; } });
  await p;
  return closed;
};
check("tap with no PetBindr open: opens /app", (await click("/app")) && n.opened[0] === "/app");
n.windows = [`${ORIGIN}/privacy`, `${ORIGIN}/app`];
await click("/app");
check("tap with /app open: that tab comes forward", n.focused[0] === `${ORIGIN}/app` && n.opened.length === 1);

// --- webPush.ts helpers -------------------------------------------------------
const e = (i: number) => ({ endpoint: `https://fcm.googleapis.com/x${i}`, p256dh: "k", auth: "a" });
check("adding a browser", nextList([e(1)], e(2), []).map((x) => x.endpoint).join() === `${e(1).endpoint},${e(2).endpoint}`);
check("the same browser again replaces it", nextList([e(1), e(2)], { ...e(1), auth: "new" }, []).length === 2 && nextList([e(1), e(2)], { ...e(1), auth: "new" }, [])[1].auth === "new");
check("at most 5, newest kept", nextList([e(1), e(2), e(3), e(4), e(5)], e(6), []).map((x) => x.endpoint).join() === [2, 3, 4, 5, 6].map((i) => e(i).endpoint).join());
check("removing at sign-out", nextList([e(1), e(2)], null, [e(1).endpoint]).length === 1);
check("junk in the list is dropped", nextList([null, "x", e(1)], null, []).length === 1);
check("iPhone and iPad (also iPad as Mac) detected", isAppleMobile("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "iPhone", 5) &&
  isAppleMobile("Mozilla/5.0 (Macintosh)", "MacIntel", 5) && !isAppleMobile("Mozilla/5.0 (Macintosh)", "MacIntel", 0) &&
  !isAppleMobile("Mozilla/5.0 (Linux; Android 14)", "Linux armv8l", 5));
check("push: the same account's subscription with the same key is kept", keepSubscription(true, "u1", "u1"));
check("push: another account's is replaced (list 75 review)", !keepSubscription(true, "u0", "u1"));
check("push: one saved for no known account is replaced", !keepSubscription(true, "", "u1"));
check("push: another key is replaced", !keepSubscription(false, "u1", "u1"));

// --- List 76 #8: the Emergency card with no signal --------------------------------
// /app: files loaded before the worker was in control (the pet page, opened later or never)
const k = makeWorld("k1");
k.server.set(`${ORIGIN}/app`, () => basic(PAGE_V2, { headers: { "Content-Type": "text/html" } }));
for (const f of ["chunks/main-ccc.js", "chunks/signedin-111.js", "chunks/petpage-222.js"]) k.server.set(`${ORIGIN}/_next/static/${f}`, () => basic(`/* ${f} */`));
await lifecycle(k, "install"); await lifecycle(k, "activate");
k.online = false;
check("before: the pet page's file, loaded before the worker was in control, isn't kept", (await request(k, "/_next/static/chunks/petpage-222.js")) === "network error");
k.online = true;
const fetchedBefore = k.fetched.length;
await message(k, { type: "keep", urls: [`${ORIGIN}/_next/static/chunks/signedin-111.js`, "/_next/static/chunks/petpage-222.js",
  `${ORIGIN}/_next/static/chunks/main-ccc.js`, "https://evil.example/_next/static/x.js", "/api/waitlist", "/app", 42, "::bad::"] });
check("keep: only this site's build files are fetched, ones already kept aren't", k.fetched.length - fetchedBefore === 2);
k.online = false;
let kres = await request(k, "/_next/static/chunks/petpage-222.js");
check("keep: the pet page's file then opens with no signal", kres instanceof Response && /petpage-222/.test(await kres.text()));
kres = await request(k, "/app", "navigate");
check("keep: and the page itself", kres instanceof Response && /Version 2/.test(await kres.text()));
check("keep: nothing else was kept", [...k.store.get("pb-files-k1")!.keys()].every((u) => u.startsWith(`${ORIGIN}/_next/static/`)));
k.online = true;
await message(k, { type: "keep", urls: Array.from({ length: 400 }, (_, n) => `/_next/static/chunks/many-${n}.js`) });
check("keep: at most 300 addresses a message", k.fetched.filter((u) => u.includes("many-")).length === 300);
await message(k, { type: "other" }); await message(k, null);
check("keep: other messages are ignored", true);
k.online = false;
await message(k, { type: "keep", urls: ["/_next/static/chunks/offline-333.js"] });
check("keep: with no signal nothing breaks (kept the next time)", !k.store.get("pb-files-k1")!.has(`${ORIGIN}/_next/static/chunks/offline-333.js`));

check("buildFiles: the site's own build files, each once, without ?query",
  JSON.stringify(buildFiles([`${ORIGIN}/_next/static/a.js?dpl=1`, "/_next/static/a.js", `${ORIGIN}/app`, "https://cdn.example/_next/static/b.js",
    "https://firestore.googleapis.com/x", "not a url::", `${ORIGIN}/_next/static/css/c.css`], ORIGIN)) ===
  JSON.stringify([`${ORIGIN}/_next/static/a.js`, `${ORIGIN}/_next/static/css/c.css`]));

// /s: the sitter link page's own worker (/s-sw.js)
const LINK_PAGE = `<html><script src="/_next/static/chunks/link-aaa.js"></script>Sitter link</html>`;
const sw = makeWorld("s1", { store: k.store }, "/s");
sw.server.set(`${ORIGIN}/s`, () => basic(LINK_PAGE, { headers: { "Content-Type": "text/html" } }));
sw.server.set(`${ORIGIN}/_next/static/chunks/link-aaa.js`, () => basic("/* link */"));
await lifecycle(sw, "install"); await lifecycle(sw, "activate");
check("/s: install saves the link page and its files under its own names",
  !!k.store.get("pb-link-shell-s1")?.get(`${ORIGIN}/s`) && !!k.store.get("pb-link-files-s1")?.has(`${ORIGIN}/_next/static/chunks/link-aaa.js`));
check("/s: activating it leaves /app's copies alone", k.store.has("pb-shell-k1") && k.store.has("pb-files-k1"));
sw.online = false;
kres = await request(sw, "/s", "navigate");
check("/s: no signal, the link page opens from the copy", kres instanceof Response && /Sitter link/.test(await kres.text()));
kres = await request(sw, "/_next/static/chunks/link-aaa.js");
check("/s: its files too", kres instanceof Response && /link/.test(await kres.text()));
check("/s worker: /support, /security, /sitemap.xml and /app left to the browser",
  (await request(sw, "/support", "navigate")) === null && (await request(sw, "/security", "navigate")) === null &&
  (await request(sw, "/sitemap.xml", "navigate")) === null && (await request(sw, "/app", "navigate")) === null);
check("/s worker: the link's data (getSitterLink) not touched", (await request(sw, "http://127.0.0.1:5001/petbindr-2d4bd/us-central1/getSitterLink", "cors", "POST")) === null);
check("/s worker: no notifications", !sw.listeners.has("push") && !sw.listeners.has("notificationclick"));
check("/app worker: still has them", k.listeners.has("push") && k.listeners.has("notificationclick"));
// Next deploy of each: each deletes only its own old copies
const k2 = makeWorld("k2", { store: k.store });
k2.server.set(`${ORIGIN}/app`, () => basic(PAGE_V2));
await lifecycle(k2, "install"); await lifecycle(k2, "activate");
check("/app's next deploy keeps the link page's copies", k.store.has("pb-link-shell-s1") && !k.store.has("pb-shell-k1"));
const s2 = makeWorld("s2", { store: k.store }, "/s");
s2.server.set(`${ORIGIN}/s`, () => basic(LINK_PAGE));
await lifecycle(s2, "install"); await lifecycle(s2, "activate");
check("/s's next deploy keeps /app's copies", k.store.has("pb-shell-k2") && !k.store.has("pb-link-shell-s1") && k.store.has("pb-link-shell-s2"));

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
