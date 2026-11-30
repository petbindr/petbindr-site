// Checks for app/s/pendingCheckOffs.ts (sitter link check-offs made with no
// signal, Fresh list 15 O1). Run: node scripts/link-queue-test.mts
import { addPending, flushPending, pendingKey, readPending, removePending, type PendingCheckOff } from "../app/s/pendingCheckOffs.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

const OFFLINE = "Couldn't reach PetBindr. Check your connection and try again.";
const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, v); },
  removeItem: (k: string) => { mem.delete(k); },
};
const LINK = "a".repeat(43);
const now = Date.now();
const dinner: PendingCheckOff = { petId: "rex", kind: "feeding", itemId: "dinner", due: now - 3600e3, at: now - 60e3 };
const dose: PendingCheckOff = { petId: "rex", kind: "medication", itemId: "med1", due: now - 1800e3, at: now - 30e3, glucose: 140 };

// Queueing
check("nothing queued at first", readPending(store, LINK).length === 0);
addPending(store, LINK, dinner);
addPending(store, LINK, dose);
check("two queued", readPending(store, LINK).length === 2);
addPending(store, LINK, { ...dinner, amount: "some", at: now - 20e3 });
const afterChange = readPending(store, LINK);
check("tapping the same row again replaces it (ate some)", afterChange.length === 2 &&
  afterChange.find((p) => p.itemId === "dinner")?.amount === "some");
check("kept per link", readPending(store, "b".repeat(43)).length === 0);
check("no storage (private mode): nothing, no crash", readPending(null, LINK).length === 0 && addPending(null, LINK, dinner).length === 1);

// Still no signal: nothing sent, all kept
let sent: PendingCheckOff[] = [];
let r = await flushPending(store, LINK, async () => { throw new Error(OFFLINE); }, OFFLINE);
check("offline: nothing sent, both kept", r.sent === 0 && r.left.length === 2 && readPending(store, LINK).length === 2);

// Back online: sent in the order tapped, queue emptied
r = await flushPending(store, LINK, async (p) => { sent.push(p); return { done: {}, already: false }; }, OFFLINE);
check("online: both sent", r.sent === 2 && r.left.length === 0 && readPending(store, LINK).length === 0);
check("in the order tapped (dose first)", sent[0]?.itemId === "med1" && sent[1]?.itemId === "dinner");
check("with the amount and the reading", sent[1]?.amount === "some" && sent[0]?.glucose === 140);
check("storage key removed when empty", mem.size === 0);

// Signal drops halfway: the first goes, the second stays
addPending(store, LINK, dinner); addPending(store, LINK, dose);
sent = [];
let calls = 0;
r = await flushPending(store, LINK, async (p) => { if (calls++ > 0) throw new Error(OFFLINE); sent.push(p); return {}; }, OFFLINE);
check("signal lost halfway: one sent, one kept", r.sent === 1 && r.left.length === 1 && r.left[0].itemId === "med1");

// The server says no (link ended): dropped and reported, the rest still sent
addPending(store, LINK, { ...dinner, at: now - 50e3 });
r = await flushPending(store, LINK, async (p) => {
  if (p.kind === "feeding") throw new Error("This link isn't active anymore, so check-offs can't be saved.");
  return {};
}, OFFLINE);
check("refused one reported and dropped, the other sent", r.refused.length === 1 && r.refused[0].entry.itemId === "dinner" &&
  r.sent === 1 && readPending(store, LINK).length === 0);

// A tap made while the queue is sending stays queued
addPending(store, LINK, dinner);
r = await flushPending(store, LINK, async () => { addPending(store, LINK, { ...dose, at: Date.now() }); return {}; }, OFFLINE);
check("a tap during sending isn't lost", readPending(store, LINK).some((p) => p.itemId === "med1"));
removePending(store, LINK, pendingKey(dose));
check("undo on a queued row takes it off", readPending(store, LINK).length === 0);

// Old ones (from a page left closed for days) are dropped, not sent
addPending(store, LINK, { ...dinner, at: now - 3 * 86400e3 });
check("a check-off queued days ago is dropped", readPending(store, LINK).length === 0);
mem.set(`petbindr-link-pending:${LINK}`, "{not json");
check("broken storage reads as empty", readPending(store, LINK).length === 0);

// Resending one that did arrive answers "already" on the server: functions
// scripts/link-one-log-test.cjs (tests/run-all.sh link-one-log)

console.log(`\n${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
