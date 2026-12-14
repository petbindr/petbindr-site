// A saved copy another tab kept open at sign-out (signOut.ts `clearLeftCopy`), cleared on a
// later visit while signed out, but only with nothing unsent in it (list 79 #10, review
// fl75): that other tab may have queued a check-off after the sign-out check (offline). As
// in the app, unsent changes keep the copy, so they send when that account signs in here
// again. No Firebase imports here, so the rule can be tested in Node
// (scripts/sign-out-left-copy-test.mts).

export type LeftCopyResult = "notFlagged" | "unsent" | "cleared" | "otherTabs";

/** How long changes left unsent in the saved copy keep it (D35 a, Richard 2026-12-14; list 81 O1): after that a
 *  clean sign-out or a signed-out visit clears it, so other people's pet details don't stay in a shared browser
 *  for good. As the app's SignOutCopyRule.forgetAfter */
export const FORGET_AFTER_MS = 30 * 24 * 3600 * 1000;

/** When changes were first seen left unsent in the copy (localStorage, signedInHint.ts KEPT_SINCE_KEY). `now`
 *  for the tests */
export type KeptClock = { since: () => number | null; set: (ms: number | null) => void; now?: () => number };

/** Whether `queued` changes still keep the copy: can't tell (null) keeps it; queued ones keep it for 30 days from
 *  when they were first seen (the clock starts at the first look that finds them). D35 a */
export function keepsCopy(queued: number | null, kept?: KeptClock): boolean {
  // Nothing waits: the clock is stopped, so changes left later start their own 30 days (review fl81 c-3)
  if (queued === 0) { kept?.set(null); return false; }
  if (queued === null || !kept) return true;
  const now = kept.now ? kept.now() : Date.now();
  const since = kept.since();
  if (since === null || !Number.isFinite(since)) { kept.set(now); return true; }
  return now - since < FORGET_AFTER_MS;
}

/** Signed in and everything sent (signOut.ts `forgetKeptClockOnceSent`): with no account's changes left in the
 *  copy the clock stops. It kept running from an older Sign Out Anyway, so changes left unsent by a later
 *  sign-out the server made were cleared at once instead of kept 30 days (review fl81 c-3). */
export function forgetClockIfNoneQueued(queued: number | null, kept: KeptClock): void {
  if (queued === 0) kept.set(null);
}

/** Clears and, once cleared, stops the clock */
async function clearAndForget(clear: () => Promise<"cleared" | "otherTabs">, kept?: KeptClock): Promise<"cleared" | "otherTabs"> {
  const result = await clear();
  if (result === "cleared") kept?.set(null);
  return result;
}

/** flagged: the "clear later" mark is set; queuedWrites: changes waiting to be sent (null =
 *  couldn't tell); clear: clears the copy ("otherTabs" while a tab still has it open) */
export async function clearLeftCopyWith(deps: {
  flagged: () => boolean;
  queuedWrites: () => Promise<number | null>;
  clear: () => Promise<"cleared" | "otherTabs">;
  /** D35 a: changes unsent for 30 days no longer keep it */
  kept?: KeptClock;
}): Promise<LeftCopyResult> {
  if (!deps.flagged()) return "notFlagged";
  const queued = await deps.queuedWrites().catch(() => null);
  // Couldn't tell: keep it (a lost check-off is worse than a copy kept a while longer).
  // The mark stays, so a later signed-out visit looks again once they've been sent.
  if (keepsCopy(queued, deps.kept)) return "unsent";
  return clearAndForget(deps.clear, deps.kept);
}

/** The database's own name for the saved copy (Firestore web SDK: "firestore/<app name>/
 *  <project>/main", or "<project>.<database>" for a database other than the default) */
export function savedCopyDbName(appName: string, projectId: string, database = "(default)"): string {
  return `firestore/${appName}/${database === "(default)" ? projectId : `${projectId}.${database}`}/main`;
}

/** How many changes the saved copy still has waiting to be sent, read straight from
 *  IndexedDB without starting the database (its "mutations" store holds every account's
 *  unsent writes; a sent one is removed). 0 when there is no copy; null when it can't be
 *  read. Never creates the database. */
export function countQueuedWrites(idb: IDBFactory | undefined, dbName: string): Promise<number | null> {
  return new Promise((resolve) => {
    if (!idb) { resolve(null); return; }
    let none = false;
    let request: IDBOpenDBRequest;
    try { request = idb.open(dbName); } catch { resolve(null); return; }
    // No such database: opening would make an empty one, so stop the upgrade (nothing saved)
    request.onupgradeneeded = () => { none = true; try { request.transaction?.abort(); } catch { /* aborted */ } };
    request.onerror = () => resolve(none ? 0 : null);
    request.onblocked = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      const done = (n: number | null) => { try { db.close(); } catch { /* closed */ } resolve(n); };
      // A newer Firestore in another tab upgrading its database mustn't wait on this look (list 79 O4 review)
      db.onversionchange = () => done(null);
      if (!db.objectStoreNames.contains("mutations")) { done(0); return; }
      try {
        const count = db.transaction("mutations", "readonly").objectStore("mutations").count();
        count.onsuccess = () => done(count.result);
        count.onerror = () => done(null);
      } catch { done(null); }
    };
  });
}

/** While the Not Sent Yet box shows (SignedIn.tsx): calls `onSent` once the changes that
 *  were waiting have been sent, so the box stops saying they haven't (list 80 S2 finding,
 *  fixed in O2). `wait` is Firestore's waitForPendingWrites: it rejects when the user
 *  changes, which counts as not sent. Returns a stop function (box closed first). */
export function whenAllSent(wait: () => Promise<unknown>, onSent: () => void): () => void {
  let stopped = false;
  wait().then(() => { if (!stopped) onSent(); }, () => {});
  return () => { stopped = true; };
}

/** A sign-out with nothing of this account's unsent (signOut.ts): the copy is cleared only
 *  when no other account's changes wait in it either. The sign-out check (waitForPendingWrites)
 *  sees only the account signing out, but the copy holds every account's queue: A's check-offs
 *  kept by Sign Out Anyway were cleared when B then signed out here (bug hunt fl80 S1). Can't
 *  tell: kept. "unsent": kept for whoever made them. */
export async function clearIfNoneQueued(deps: {
  queuedWrites: () => Promise<number | null>;
  clear: () => Promise<"cleared" | "otherTabs">;
  /** Sets the "clear later" mark: a kept copy is cleared on a later signed-out visit once
   *  nothing waits in it (clearLeftCopyWith); without it the copy stayed for good (review fl80) */
  markLater: () => void;
  /** D35 a: changes unsent for 30 days no longer keep it */
  kept?: KeptClock;
}): Promise<"cleared" | "otherTabs" | "unsent"> {
  const queued = await deps.queuedWrites().catch(() => null);
  if (keepsCopy(queued, deps.kept)) { deps.markLater(); return "unsent"; }
  return clearAndForget(deps.clear, deps.kept);
}
