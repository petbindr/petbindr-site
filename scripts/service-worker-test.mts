// Checks for the /app service worker (app/app/swSource.ts, list 75 #13 and #14), run in a
// stand-in for the browser (events, caches, fetch), and the helpers in app/app/pushList.ts.
// Run: node scripts/service-worker-test.mts
import vm from "node:vm";
import { serviceWorkerSource } from "../app/app/swSource.ts";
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
function makeWorld(version: string, shared?: { store: Map<string, Map<string, Res>> }) {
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
  vm.runInNewContext(serviceWorkerSource(version), { self, caches, fetch: fetchFn, URL, Response, Headers, console });
  return world;
}
async function lifecycle(world: ReturnType<typeof makeWorld>, type: "install" | "activate") {
  let p: Promise<unknown> = Promise.resolve();
  world.listeners.get(type)!({ waitUntil: (x: Promise<unknown>) => { p = x; } });
  await p;
}
async function request(world: ReturnType<typeof makeWorld>, url: string, mode = "no-cors", method = "GET") {
  let p: Promise<Res> | null = null;
  world.listeners.get("fetch")!({ request: { url: new URL(url, ORIGIN).href, mode, method }, respondWith: (x: Promise<Res>) => { p = x; } });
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

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
