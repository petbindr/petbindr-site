// Checks for the /app service worker (app/app/swSource.ts, list 75 #13), run in a
// stand-in for the browser (events, caches, fetch), and the helpers in app/app/pushList.ts.
// Run: node scripts/service-worker-test.mts
import vm from "node:vm";
import { serviceWorkerSource } from "../app/app/swSource.ts";
import { nextList, isAppleMobile } from "../app/app/pushList.ts";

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

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
