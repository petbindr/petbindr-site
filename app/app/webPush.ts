// Notifications in this browser (list 75 #13). Turned on and off in Alerts (SignedIn.tsx):
// the browser asks for permission only after that tap. The subscription (an address at
// the browser's push service plus its keys) is saved in users/{uid}.webPushSubscriptions,
// at most 5 browsers (firestore.rules webPushListOk); the server sends missed doses and
// feedings and sitter updates there when it can't reach the iPhone app, and email is the
// fallback (functions/src/webpush.js, alerts.js alertUser).
//
// Taken off the account at sign-out (signOut.ts) and when the browser's permission is
// refused or withdrawn (`tidyHere`, and the server drops one the push service calls gone).
//
// iPhone and iPad: only after adding PetBindr to the Home Screen and opening it from
// there, on iOS 16.4 or later (Safari has no notifications for web pages in a tab).

import { doc, runTransaction, Timestamp } from "firebase/firestore";
import { firebase } from "./firebase";
import { isAppleMobile, keepSubscription, nextList, type Entry } from "./pushList";

export const SW_URL = "/app-sw.js";
export const SW_SCOPE = "/app";
const ENDPOINT_KEY = "pb-push-endpoint";
const OWNER_KEY = "pb-push-owner"; // the account the stored endpoint was saved for
// For the local emulators only (tools/dev/web-push-keys.cjs in the app repo); production's
// public key is the Vercel variable NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY
const EMULATOR_PUBLIC_KEY = "BMM4iQUqFa8mylfQGY_Hi7OYCxsyP_W-m834kCR0t6gYnf4FiE8ndV95K7aPDH0viYr-2Ute985t721L1frWMtw";
export const PUBLIC_KEY = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY ||
  (process.env.NEXT_PUBLIC_USE_EMULATORS === "1" ? EMULATOR_PUBLIC_KEY : "");

export type { Entry } from "./pushList";
/** "unavailable": not set up on this site yet; "iphone": iPhone/iPad in a tab; "unsupported":
 *  a browser without notifications; "blocked": refused in the browser's settings */
export type PushState = "unavailable" | "iphone" | "unsupported" | "blocked" | "off" | "on";


function standalone(): boolean {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch { return false; }
}

function supported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function storedEndpoint(): string {
  try { return localStorage.getItem(ENDPOINT_KEY) || ""; } catch { return ""; }
}
function storeEndpoint(e: string, uid = "") {
  try {
    if (e) { localStorage.setItem(ENDPOINT_KEY, e); localStorage.setItem(OWNER_KEY, uid); }
    else { localStorage.removeItem(ENDPOINT_KEY); localStorage.removeItem(OWNER_KEY); }
  } catch { /* blocked */ }
}
function storedOwner(): string {
  try { return localStorage.getItem(OWNER_KEY) || ""; } catch { return ""; }
}

/** The worker for /app; also keeps the page for opening with no signal (swSource.ts). */
export function registerWorker(): Promise<ServiceWorkerRegistration> | null {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE, updateViaCache: "none" });
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration(SW_SCOPE);
  return reg ? reg.pushManager.getSubscription() : null;
}

/** What Alerts shows for this browser, given the account's saved subscriptions. */
export async function pushStateHere(saved: Entry[]): Promise<PushState> {
  if (!PUBLIC_KEY) return "unavailable";
  if (!supported()) {
    return isAppleMobile(navigator.userAgent, navigator.platform, navigator.maxTouchPoints || 0) && !standalone() ? "iphone" : "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted") return "off";
  const sub = await currentSubscription().catch(() => null);
  return sub && saved.some((e) => e.endpoint === sub.endpoint) ? "on" : "off";
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}


async function saveList(uid: string, add: Entry | null, remove: string[]) {
  const { db } = firebase();
  const ref = doc(db, "users", uid);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const before = snap.get("webPushSubscriptions");
    const after = nextList(before, add, remove);
    if (JSON.stringify(after.map((e) => e.endpoint)) !== JSON.stringify((Array.isArray(before) ? before : []).map((e: Entry) => e?.endpoint))) {
      tx.set(ref, { webPushSubscriptions: after }, { merge: true });
    }
  });
}

/** After the tap on "Turn on": asks the browser, subscribes, saves. The new state. */
export async function turnOnHere(uid: string): Promise<PushState> {
  if (!PUBLIC_KEY || !supported()) return pushStateHere([]);
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    await turnOffHere(uid).catch(() => {});
    return permission === "denied" ? "blocked" : "off";
  }
  const reg = await registerWorker()!;
  await navigator.serviceWorker.ready;
  const key = keyBytes(PUBLIC_KEY);
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // Made with another key (the key was changed), or for another account: start again
    const had = sub.options?.applicationServerKey;
    const same = !!had && new Uint8Array(had).every((b, i) => b === key[i]) && new Uint8Array(had).length === key.length;
    if (!keepSubscription(same, storedOwner(), uid)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const j = sub.toJSON();
  if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) throw new Error("no subscription");
  const old = storedEndpoint();
  await saveList(uid, { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, addedAt: Timestamp.now() }, old && old !== j.endpoint ? [old] : []);
  storeEndpoint(j.endpoint, uid);
  return "on";
}

/** Stops notifications in this browser: off the account, and the browser unsubscribed. */
export async function turnOffHere(uid: string): Promise<void> {
  const sub = await currentSubscription().catch(() => null);
  const endpoints = [...new Set([sub?.endpoint, storedEndpoint()].filter((e): e is string => !!e))];
  if (endpoints.length) await saveList(uid, null, endpoints);
  storeEndpoint("");
  if (sub) await sub.unsubscribe().catch(() => false);
}

/**
 * Signing out (signOut.ts): as turnOffHere, but never holds sign-out up for long. With
 * no signal the account keeps the entry; the browser is unsubscribed anyway, so the push
 * service answers "gone" to the next send and the server removes it then.
 */
export async function forgetPushHere(uid: string | undefined, timeoutMs = 2500): Promise<void> {
  if (!uid || typeof window === "undefined") return;
  const sub = await currentSubscription().catch(() => null);
  if (!sub && !storedEndpoint()) return;
  await Promise.race([turnOffHere(uid).catch(() => {}), new Promise((r) => setTimeout(r, timeoutMs))]);
  if (sub) await sub.unsubscribe().catch(() => false);
  storeEndpoint("");
}

/** On opening Alerts: permission refused or withdrawn since → off the account too. */
export async function tidyHere(uid: string, saved: Entry[]): Promise<void> {
  if (!supported() || Notification.permission !== "denied") return;
  const mine = storedEndpoint();
  if (mine && saved.some((e) => e.endpoint === mine)) await turnOffHere(uid);
  else storeEndpoint("");
}
