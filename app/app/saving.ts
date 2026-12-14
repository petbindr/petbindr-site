"use client";

// Saves with no signal or a slow one (list 75 #4, web review #1). Firestore keeps
// a write on this device (firebase.ts: the saved-on-device cache) and sends it
// when the connection is back, but the write's promise waits for the server: a
// form waiting on it said "Saving…" for as long as you waited, with nothing
// telling you it was kept, so people reloaded and typed it again.
//
// sendOrQueue() waits a short while for the server, then calls the save done
// on this device ("queued"): the form closes as after a save, and a notice at
// the bottom of the page (QueuedNotice in HomeApp) says it isn't sent yet and
// goes away once Firestore has sent everything. A refusal that comes after that
// (the rules: access changed) also shows there; Firestore takes the change back
// on this device, so the page shows it unsaved.
//
// Not for transactions or for writes whose result is needed next.
//
// Transactions can't be queued (they read from the server first): with no
// signal they fail, and the message says it wasn't saved (NOT_SAVED).

/** How long a save waits for the server before it's called kept on this device */
export const QUEUE_AFTER_MS = 4000;

/** Said under a check-off or save that is kept on this device (the app's "Not sent yet") */
export const NOT_SENT_YET = "Not sent yet. It’ll send when you’re back online; keep this page open until then.";

/** A save that failed and won't be sent later */
export const NOT_SAVED = "Not saved: couldn't reach PetBindr. Check your connection and try again.";

/** For a form's done message: what was saved, plus that it hasn't been sent if it was kept */
export function savedText(text: string, how: "sent" | "queued"): string {
  return how === "sent" ? text : `${text} ${NOT_SENT_YET}`;
}

type Listener = () => void;
let queued = 0;
let refused = false;
// Bumped at sign-out: saves queued before it no longer count (bug hunt fl80 S2)
let generation = 0;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());

/** For QueuedNotice: how many saves are waiting, and whether one was refused once sent */
export function queuedState() { return { queued, refused }; }
export function onQueuedChange(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; }
export function clearRefused() { refused = false; emit(); }
/** At sign-out (signOut.ts): the notice was that account's, and the page isn't reloaded, so the
 *  next person signing in here saw "2 changes are saved on this device" (bug hunt fl80 S2) */
export function forgetQueued() { generation += 1; queued = 0; refused = false; emit(); }

function offline() {
  try { return typeof navigator !== "undefined" && navigator.onLine === false; } catch { return false; }
}

/**
 * Waits for a write to reach the server, for at most QUEUE_AFTER_MS (no wait when
 * the browser knows it's offline). A refusal in that time is thrown as usual.
 * After that: "queued" (kept on this device, sent when the signal's back).
 */
export async function sendOrQueue(write: Promise<unknown>): Promise<"sent" | "queued"> {
  // Taken before the wait: a sign-out during it means this save was the old account's (review fl80)
  const mine = generation;
  const sent = write.then(() => "sent" as const);
  const waited = new Promise<"queued">((resolve) => setTimeout(() => resolve("queued"), offline() ? 0 : QUEUE_AFTER_MS));
  const how = await Promise.race([sent, waited]);
  if (how === "sent") return "sent";
  if (mine !== generation) return "queued";
  queued += 1;
  emit();
  // A refusal once sent (no one is waiting on the form any more): said in the notice
  sent.catch(() => { if (mine === generation) { refused = true; emit(); } });
  // The count goes down when everything this device kept has been sent (or refused)
  const done = () => { if (mine !== generation) return; queued = Math.max(0, queued - 1); emit(); };
  sent.then(done, done);
  return "queued";
}

/** A delete that failed and won't be sent later */
export const NOT_DELETED = "Not deleted: couldn't reach PetBindr. Check your connection and try again.";

// A save the rules refused reached PetBindr fine: saying "couldn't reach PetBindr"
// sent people to check a connection that worked (list 77 #8). The rules don't say
// which check failed, so the message names the two usual causes.

/** True when the server answered and refused the write (Firestore's or Storage's rules). Not
 * failed-precondition: Firestore uses it for a missing index or a stopped client, not the rules */
export function isRefusal(e: unknown): boolean {
  const code = errorCode(e);
  return code !== null && (code.includes("permission-denied") || code.includes("unauthorized"));
}

function errorCode(e: unknown): string | null {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
}

// Only these (or no code at all) mean the write never got through; any other coded error
// reached PetBindr, so "couldn't reach" would send people to check a connection that works.
const NETWORK_CODES = ["unavailable", "deadline-exceeded", "network-request-failed", "retry-limit-exceeded"];

/** True when the error means the write didn't get through (no signal, a timeout) or says nothing */
export function isNotSent(e: unknown): boolean {
  const code = errorCode(e);
  return code === null || NETWORK_CODES.some((c) => code.includes(c));
}

/** A save the server refused */
export const NOT_SAVED_REFUSED = "Not saved: PetBindr didn't accept this change. You may no longer have edit access to this pet, or a value is outside what's allowed. Reload the page to see what's saved.";

/** A save or delete of something already deleted elsewhere */
export const NOT_FOUND = "Not saved: this was deleted on another device. Reload the page to see what's saved.";

/** Any other error PetBindr answered with */
export const NOT_SAVED_OTHER = "Not saved: something went wrong. Reload the page and try again.";

/** A delete that reached PetBindr and failed for another reason */
export const NOT_DELETED_OTHER = "Not deleted: something went wrong. Reload the page and try again.";

/** A delete the server refused */
export const NOT_DELETED_REFUSED = "Not deleted: PetBindr didn't accept this. You may no longer have edit access to this pet. Reload the page to see what's saved.";

/** The message for a failed save: refused, or not sent */
export function notSaved(e: unknown): string {
  if (isRefusal(e)) return NOT_SAVED_REFUSED;
  if (isNotSent(e)) return NOT_SAVED;
  return errorCode(e)?.includes("not-found") ? NOT_FOUND : NOT_SAVED_OTHER;
}

/** The message for a failed delete: refused, or not sent */
export function notDeleted(e: unknown): string {
  if (isRefusal(e)) return NOT_DELETED_REFUSED;
  return isNotSent(e) ? NOT_DELETED : NOT_DELETED_OTHER;
}
