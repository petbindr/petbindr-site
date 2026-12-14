// Signing out of /app (list 75 #9, fl74 O4 finding). The database keeps a copy of what
// was read in this browser (IndexedDB, firebase.ts), so check-offs work with no signal.
// Signing out now clears that copy, unless changes made here are still waiting to be
// sent: then the person is warned first (SignedIn.tsx), and if they sign out anyway the
// copy stays, so those changes send after they sign in here again (as in the app).
// Another PetBindr tab still open keeps the copy in use: it is cleared on a later visit
// while signed out (`clearLeftCopy`), only if nothing in it is still waiting to be sent.

import { signOut } from "firebase/auth";
import { clearIndexedDbPersistence, terminate, waitForPendingWrites, type Firestore } from "firebase/firestore";
import { firebase, forgetFirestore } from "./firebase";
import { GLUCOSE_SEEN_KEY } from "./glucoseSeen";
import { forgetPushHere } from "./webPush";
import { CLEAR_LATER_KEY, KEPT_SINCE_KEY, SIGN_OUT_NOTE_EVENT, SIGN_OUT_NOTE_KEY, signOutHereState } from "./signedInHint";
import { clearIfNoneQueued, clearLeftCopyWith, countQueuedWrites, forgetClockIfNoneQueued, savedCopyDbName, whenAllSent, type KeptClock, type LeftCopyResult } from "./leftCopy";
import { forgetQueued } from "./saving";

function note(text: "kept" | "keptForOthers" | "otherTabs") {
  try { storage("session")?.setItem(SIGN_OUT_NOTE_KEY, text); } catch { /* blocked */ }
  window.dispatchEvent(new Event(SIGN_OUT_NOTE_EVENT));
}

function storage(kind: "local" | "session"): Storage | null {
  try { return kind === "local" ? window.localStorage : window.sessionStorage; } catch { return null; }
}

/** When changes were first seen left unsent in the copy (D35 a, leftCopy.ts `keepsCopy`) */
const keptClock: KeptClock = {
  since: () => { try { const v = storage("local")?.getItem(KEPT_SINCE_KEY); return v ? Number(v) : null; } catch { return null; } },
  set: (ms) => { try { if (ms === null) storage("local")?.removeItem(KEPT_SINCE_KEY); else storage("local")?.setItem(KEPT_SINCE_KEY, String(ms)); } catch { /* blocked */ } },
};

function markLater() {
  try { storage("local")?.setItem(CLEAR_LATER_KEY, "1"); } catch { /* blocked */ }
}

/** Whether changes made in this browser haven't reached PetBindr yet: everything sent
 *  within `timeoutMs` counts as none (the app's CheckOffDelivery.unsentBeforeSignOut) */
export async function hasUnsentChanges(timeoutMs = 1500): Promise<boolean> {
  const { db } = firebase();
  const sent = await Promise.race([
    waitForPendingWrites(db).then(() => true, () => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
  ]);
  return !sent;
}

/** Signed in (HomeApp): once this account's changes have been sent and none of any account's wait in the copy,
 *  the 30-day clock of an older Sign Out Anyway stops (leftCopy.ts `forgetClockIfNoneQueued`, review fl81 c-3) */
export function forgetKeptClockOnceSent(): void {
  if (keptClock.since() === null) return;
  const { db } = firebase();
  whenAllSent(() => waitForPendingWrites(db), () => {
    queuedIn(db).then((n) => forgetClockIfNoneQueued(n, keptClock), () => {});
  });
}

/** The Not Sent Yet box: `onSent` once everything waiting has been sent (leftCopy.ts
 *  `whenAllSent`). Returns a stop function. */
export function watchUntilSent(onSent: () => void): () => void {
  return whenAllSent(() => waitForPendingWrites(firebase().db), onSent);
}

/**
 * Signs out. `keepSavedCopy`: changes are still waiting and the person chose Sign Out
 * Anyway, so the copy stays for them. Otherwise the copy is cleared ("cleared"), or, when
 * another tab has it open, left to clear later ("otherTabs").
 */
export async function signOutHere({ keepSavedCopy }: { keepSavedCopy: boolean }): Promise<"cleared" | "kept" | "otherTabs"> {
  signOutHereState.running = true;
  try { return await signOutRunning(keepSavedCopy); } finally { signOutHereState.running = false; }
}

async function signOutRunning(keepSavedCopy: boolean): Promise<"cleared" | "kept" | "otherTabs"> {
  const { auth, db } = firebase();
  window.location.hash = "";
  // Which medications take glucose readings: pet details too (glucoseSeen.ts)
  try { storage("local")?.removeItem(GLUCOSE_SEEN_KEY); } catch { /* blocked */ }
  // This browser's notifications (list 75 #13): off the account while still signed in
  await forgetPushHere(auth.currentUser?.uid).catch(() => {});
  await signOut(auth).catch(() => {});
  // The "saved on this device" notice was this account's (saving.ts); the page isn't reloaded
  forgetQueued();
  if (keepSavedCopy) {
    // Kept for 30 days at most, and only while changes are still waiting in it (D35 a): the mark has a later
    // signed-out visit clear it once they've been sent, or once 30 days have passed. The clock starts now
    keptClock.set(Date.now());
    markLater();
    // Stopped as on a clean sign-out (the waiting changes are already in the copy): left running signed out, it
    // still shared the copy with this browser's other PetBindr tabs, and one signed in again there had every pet's
    // reads refused ("Couldn't load …") until a reload (list 81 O2, two tabs in a real browser)
    try { await terminate(db); forgetFirestore(); } catch { /* stopped on the next page load */ }
    note("kept");
    return "kept";
  }
  // Stopped first, so nothing more is queued; then cleared only with no other account's
  // changes waiting in it (leftCopy.ts clearIfNoneQueued)
  try { await terminate(db); forgetFirestore(); } catch { /* cleared below, or left for later */ }
  const result = await clearIfNoneQueued({
    queuedWrites: () => queuedIn(db),
    clear: () => clearCopy(db, false),
    markLater,
    kept: keptClock,
  });
  if (result === "unsent") { note("keptForOthers"); return "kept"; }
  if (result === "otherTabs") note("otherTabs");
  return result;
}

/** Changes waiting in the saved copy, every account's (leftCopy.ts countQueuedWrites). Given
 *  the stopped database: firebase() after forgetFirestore() would start a new one */
function queuedIn(db: Firestore): Promise<number | null> {
  return countQueuedWrites(typeof indexedDB === "undefined" ? undefined : indexedDB,
    savedCopyDbName(db.app.name, db.app.options.projectId ?? ""));
}

async function clearCopy(db: Firestore, started: boolean): Promise<"cleared" | "otherTabs"> {
  try {
    // Only a database that isn't running can be cleared; the next use starts a new one
    if (started) { await terminate(db); forgetFirestore(); }
    await clearIndexedDbPersistence(db);
    try { storage("local")?.removeItem(CLEAR_LATER_KEY); } catch { /* blocked */ }
    return "cleared";
  } catch {
    try { storage("local")?.setItem(CLEAR_LATER_KEY, "1"); } catch { /* blocked */ }
    return "otherTabs";
  }
}

/** Signed out, on a later visit: clear a copy another tab kept open at sign-out, only with
 *  nothing unsent in it (list 79 #10; leftCopy.ts). Before anything reads the database (the
 *  signed-out page doesn't). */
export async function clearLeftCopy(): Promise<LeftCopyResult> {
  return clearLeftCopyWith({
    flagged: () => storage("local")?.getItem(CLEAR_LATER_KEY) === "1",
    queuedWrites: () => queuedIn(firebase().db),
    clear: () => clearCopy(firebase().db, false),
    kept: keptClock,
  });
}
