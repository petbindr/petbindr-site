// Checks for app/app/leftCopy.ts (list 79 #10): a saved copy another tab kept open at
// sign-out is cleared on a later signed-out visit only with nothing unsent in it.
// Run: node scripts/sign-out-left-copy-test.mts
import { readFileSync } from "node:fs";
import { clearIfNoneQueued, clearLeftCopyWith, countQueuedWrites, FORGET_AFTER_MS, forgetClockIfNoneQueued, keepsCopy, savedCopyDbName, whenAllSent, type KeptClock } from "../app/app/leftCopy.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

// --- The rule
{
  let cleared = 0;
  const run = (flagged: boolean, queued: number | null | "throws", clearResult: "cleared" | "otherTabs" = "cleared") => clearLeftCopyWith({
    flagged: () => flagged,
    queuedWrites: async () => { if (queued === "throws") throw new Error("blocked"); return queued; },
    clear: async () => { cleared++; return clearResult; },
  });
  check("no mark: nothing done", (await run(false, 0)) === "notFlagged" && cleared === 0);
  check("marked, nothing unsent: cleared", (await run(true, 0)) === "cleared" && cleared === 1);
  check("marked, a change queued by the other tab: kept", (await run(true, 2)) === "unsent" && cleared === 1);
  check("can't tell (unreadable): kept", (await run(true, null)) === "unsent" && cleared === 1);
  check("reading throws: kept", (await run(true, "throws")) === "unsent" && cleared === 1);
  check("still open in a tab: left for later", (await run(true, 0, "otherTabs")) === "otherTabs" && cleared === 2);
}

// --- The database name the Firestore web SDK uses
check("default database name", savedCopyDbName("[DEFAULT]", "petbindr-2d4bd") === "firestore/[DEFAULT]/petbindr-2d4bd/main");
check("named database", savedCopyDbName("[DEFAULT]", "p", "other") === "firestore/[DEFAULT]/p.other/main");

// --- Reading the queue straight from IndexedDB (a small stand-in for the browser's)
type Dbs = Map<string, Record<string, number>>; // name -> store -> row count
function fakeIdb(dbs: Dbs, opts: { failCount?: boolean } = {}) {
  const created: string[] = [];
  const closed: string[] = [];
  const factory = {
    open(name: string) {
      const req: any = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, transaction: null, result: null };
      setTimeout(() => {
        if (!dbs.has(name)) {
          let aborted = false;
          req.transaction = { abort: () => { aborted = true; } };
          req.onupgradeneeded?.();
          if (aborted) { req.onerror?.(); return; }
          dbs.set(name, {}); created.push(name);
        }
        const stores = dbs.get(name)!;
        req.result = {
          objectStoreNames: { contains: (s: string) => s in stores },
          close: () => closed.push(name),
          transaction: (s: string) => ({ objectStore: () => ({ count: () => {
            const c: any = { result: stores[s], onsuccess: null, onerror: null };
            setTimeout(() => (opts.failCount ? c.onerror?.() : c.onsuccess?.()), 0);
            return c;
          } }) }),
        };
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
  return { factory: factory as unknown as IDBFactory, created, closed };
}
{
  const name = savedCopyDbName("[DEFAULT]", "p");
  const f = fakeIdb(new Map([[name, { mutations: 3, remoteDocuments: 40 }]]));
  check("counts the queued changes", (await countQueuedWrites(f.factory, name)) === 3);
  check("closes the database after", f.closed.includes(name));
  const empty = fakeIdb(new Map([[name, { mutations: 0 }]]));
  check("nothing queued: 0", (await countQueuedWrites(empty.factory, name)) === 0);
  const none = fakeIdb(new Map());
  check("no saved copy: 0", (await countQueuedWrites(none.factory, name)) === 0);
  check("and no empty database is made", none.created.length === 0);
  const noStore = fakeIdb(new Map([[name, { remoteDocuments: 1 }]]));
  check("no queue store: 0", (await countQueuedWrites(noStore.factory, name)) === 0);
  check("count fails: can't tell", (await countQueuedWrites(fakeIdb(new Map([[name, { mutations: 1 }]]), { failCount: true }).factory, name)) === null);
  check("no IndexedDB at all: can't tell", (await countQueuedWrites(undefined, name)) === null);
  const throwing = { open: () => { throw new Error("SecurityError"); } } as unknown as IDBFactory;
  check("opening throws (private mode): can't tell", (await countQueuedWrites(throwing, name)) === null);
}

// --- The Not Sent Yet box hears when the changes have gone (list 80 O2, 9b)
{
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let sent = 0;
  let release!: () => void;
  whenAllSent(() => new Promise<void>((r) => { release = r; }), () => sent++);
  await tick();
  check("still waiting: box unchanged", sent === 0);
  release(); await tick();
  check("sent: box told once", sent === 1);
  let late = 0;
  let release2!: () => void;
  const stop = whenAllSent(() => new Promise<void>((r) => { release2 = r; }), () => late++);
  stop(); release2(); await tick();
  check("box closed first: not told", late === 0);
  let rejected = 0;
  whenAllSent(() => Promise.reject(new Error("user changed")), () => rejected++);
  await tick();
  check("signed out meanwhile (rejects): not told", rejected === 0);
}

// --- That box doesn't claim a refused change was sent (list 81 S1): the wait also ends then
{
  const box = readFileSync(new URL("../app/app/SignedIn.tsx", import.meta.url), "utf8")
    .split('signingOut === "sent" && (')[1].split("{!verified")[0];
  check("box says nothing is left to send, keeps Sign Out", box.includes("Nothing Left to Send") && box.includes(">Sign Out</button>"));
  check("box doesn't say the changes were sent", !/All Sent|have been sent/.test(box));
}

// --- A plain sign-out clears only with no other account's changes waiting (bug hunt fl80 S1)
{
  let cleared = 0, marked = 0;
  const run = (queued: number | null | "throws", clearResult: "cleared" | "otherTabs" = "cleared") => clearIfNoneQueued({
    queuedWrites: async () => { if (queued === "throws") throw new Error("blocked"); return queued; },
    clear: async () => { cleared++; return clearResult; },
    markLater: () => { marked++; },
  });
  check("sign-out, nothing waiting from anyone: cleared", (await run(0)) === "cleared" && cleared === 1);
  check("sign-out, another account's check-off waiting: kept", (await run(3)) === "unsent" && cleared === 1);
  check("sign-out, can't tell: kept", (await run(null)) === "unsent" && (await run("throws")) === "unsent" && cleared === 1);
  check("sign-out, another tab open: left for later", (await run(0, "otherTabs")) === "otherTabs" && cleared === 2);
  // Review fl80: a kept copy is marked, so a later signed-out visit clears it once sent
  check("kept copies marked for a later clear (3 kept, 2 cleared unmarked)", marked === 3);
}

// --- D35 a (list 81 O1): changes left unsent keep the copy for 30 days, from when they were first seen
{
  const day = 24 * 3600 * 1000;
  const t0 = Date.UTC(2027, 0, 1);
  const clock = (since: number | null, now: number) => {
    const c = { value: since, now };
    const kept: KeptClock = { since: () => c.value, set: (ms) => { c.value = ms; }, now: () => c.now };
    return { c, kept };
  };
  check("D35: 30 days", FORGET_AFTER_MS === 30 * day);
  let k = clock(null, t0);
  check("D35: queued, no clock yet: kept, the clock starts now", keepsCopy(2, k.kept) && k.c.value === t0);
  k.c.now = t0 + 29.9 * day;
  check("D35: 29.9 days later: still kept", keepsCopy(2, k.kept) && k.c.value === t0);
  k.c.now = t0 + 30 * day;
  check("D35: 30 days later: no longer kept", !keepsCopy(2, k.kept));
  check("D35: nothing queued: not kept", !keepsCopy(0, clock(t0, t0).kept));
  // Review fl81 c-3: an old clock stops once nothing waits, so later changes get their own 30 days
  check("c-3: nothing queued stops an old clock", (() => { const x = clock(t0 - 40 * 24 * 3600 * 1000, t0); keepsCopy(0, x.kept); return x.c.value === null; })());
  check("c-3: signed in, all sent, none queued: clock stopped", (() => { const x = clock(t0 - 40 * 24 * 3600 * 1000, t0); forgetClockIfNoneQueued(0, x.kept); return x.c.value === null; })());
  check("c-3: ... another account's changes still queued: clock kept", (() => { const x = clock(t0 - 5, t0); forgetClockIfNoneQueued(2, x.kept); return x.c.value === t0 - 5; })());
  check("c-3: ... can't tell: clock kept", (() => { const x = clock(t0 - 5, t0); forgetClockIfNoneQueued(null, x.kept); return x.c.value === t0 - 5; })());
  check("c-3: then changes left 40 days after the old Sign Out Anyway: kept, a new 30 days", (() => { const x = clock(t0 - 40 * 24 * 3600 * 1000, t0); forgetClockIfNoneQueued(0, x.kept); return keepsCopy(3, x.kept) && x.c.value === t0; })());
  check("D35: can't tell: kept, clock untouched", (() => { const x = clock(null, t0); return keepsCopy(null, x.kept) && x.c.value === null; })());
  check("D35: no clock given (older callers): kept as before", keepsCopy(3));
  check("D35: an unreadable stored time restarts the clock", (() => { const x = clock(NaN, t0); return keepsCopy(1, x.kept) && x.c.value === t0; })());

  // a clean sign-out by someone else, then a signed-out visit
  let cleared = 0, marked = 0;
  const signOut = (queued: number, kept: KeptClock) => clearIfNoneQueued({
    queuedWrites: async () => queued, clear: async () => { cleared++; return "cleared"; }, markLater: () => { marked++; }, kept });
  k = clock(t0, t0 + 10 * day);
  check("D35: B signs out clean 10 days after A's Sign Out Anyway: kept for A, marked", (await signOut(2, k.kept)) === "unsent" && cleared === 0 && marked === 1);
  k.c.now = t0 + 31 * day;
  check("D35: ... 31 days after: cleared, the clock stops", (await signOut(2, k.kept)) === "cleared" && cleared === 1 && k.c.value === null);
  k = clock(null, t0);
  check("D35: a server sign-out's queue, first seen at a sign-out: kept, the clock starts", (await signOut(1, k.kept)) === "unsent" && k.c.value === t0);
  check("D35: nothing queued: cleared, the clock stops", (await signOut(0, clock(t0, t0 + day).kept)) === "cleared");
  const visit = (queued: number, kept: KeptClock, result: "cleared" | "otherTabs" = "cleared") => clearLeftCopyWith({
    flagged: () => true, queuedWrites: async () => queued, clear: async () => { cleared++; return result; }, kept });
  k = clock(t0, t0 + 5 * day);
  check("D35: a signed-out visit 5 days after Sign Out Anyway, still queued: kept", (await visit(1, k.kept)) === "unsent");
  k.c.now = t0 + 30 * day;
  check("D35: ... 30 days after: cleared", (await visit(1, k.kept)) === "cleared" && k.c.value === null);
  k = clock(t0, t0 + 40 * day);
  check("D35: ... a tab still has it open: left for later, the clock kept", (await visit(1, k.kept, "otherTabs")) === "otherTabs" && k.c.value === t0);
  check("D35: Sign Out Anyway with the changes sent by the next visit: cleared", (await visit(0, clock(t0, t0 + day).kept)) === "cleared");
}

// --- D35 a: the site keeps the copy only with a mark and a clock (source checks)
{
  const so = readFileSync(new URL("../app/app/signOut.ts", import.meta.url), "utf8");
  const keep = so.slice(so.indexOf("if (keepSavedCopy) {"), so.indexOf('return "kept";\n  }'));
  check("D35: Sign Out Anyway starts the clock and marks the copy", keep.includes("keptClock.set(Date.now())") && keep.includes("markLater()"));
  // List 81 O2 (two tabs in a real browser): left running signed out, this tab's database had the other tab's
  // reads refused after it signed in again, until a reload
  const stop = keep.indexOf("await terminate(db); forgetFirestore();");
  check("Sign Out Anyway stops this tab's database too, after the marks", stop > keep.indexOf("markLater()") && stop < keep.indexOf('note("kept")'));
  check("D35: both clears pass the clock",(so.match(/kept: keptClock/g) ?? []).length === 2);
  check("D35: signOutHere says while it runs", so.includes("signOutHereState.running = true") && so.includes("signOutHereState.running = false"));
  const home = readFileSync(new URL("../app/app/HomeApp.tsx", import.meta.url), "utf8");
  const look = home.indexOf("m.clearLeftCopy()"), mark = home.indexOf("wasSignedIn && !signedIn && !signOutHereState.running");
  check("D35: a sign-out the tab didn't start marks the copy, after the look", look > 0 && mark > look);
  // Bug hunt fl82 c-1: another tab clearing the copy stops this tab's database; a sign-in after a sign-out starts a new one
  const fb = readFileSync(new URL("../app/app/firebase.ts", import.meta.url), "utf8");
  check("a sign-in after this page saw a sign-out restarts the database first",
    home.includes("if (!sawSignedOut) { forgetKeptClock(); setUser(u); return; }") && home.includes("restartFirestore().finally(") &&
    fb.includes("export async function restartFirestore()") && fb.indexOf("await terminate(db)") < fb.indexOf("if (cached?.db === db) cached = null"));
  // Review fl82 c-1: a sign-up's profile write goes to the database after the restart its own sign-in started
  const signUp = home.slice(home.indexOf("createUserWithEmailAndPassword(auth"));
  check("sign-up writes its profile to the restarted database",
    signUp.indexOf("await firebaseSettled()") > 0 && signUp.indexOf("await firebaseSettled()") < signUp.indexOf("await setDoc(doc(profileDb,") &&
    !/const \{[^}]*\bdb\b[^}]*\} = firebase\(\);/.test(home.slice(home.indexOf("async function submit"))));
  check("firebaseSettled waits for a running restart",
    fb.includes("restarting = run;") && fb.includes("while (restarting) {") && fb.includes("if (restarting === run) restarting = null"));
  // Review fl82 c-2: the kept clock's look runs after a restart, not on the database being stopped
  check("kept clock forgotten after the restart",
    home.includes("restartFirestore().finally(() => { forgetKeptClock();"));
}

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
