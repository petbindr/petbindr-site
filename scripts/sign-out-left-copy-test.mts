// Checks for app/app/leftCopy.ts (list 79 #10): a saved copy another tab kept open at
// sign-out is cleared on a later signed-out visit only with nothing unsent in it.
// Run: node scripts/sign-out-left-copy-test.mts
import { readFileSync } from "node:fs";
import { clearIfNoneQueued, clearLeftCopyWith, countQueuedWrites, savedCopyDbName, whenAllSent } from "../app/app/leftCopy.ts";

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

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
