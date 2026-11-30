// Checks for app/s/pendingCheckOffs.ts (sitter link check-offs made with no
// signal, Fresh list 15 O1). Run: node scripts/link-queue-test.mts
import { addPending, flushNotes, flushPending, pendingKey, queuedCheckOffs, readPending, removePending, undoPending, type PendingCheckOff } from "../app/s/pendingCheckOffs.ts";
import { isPassingError, OFFLINE_MESSAGE } from "../app/s/callFunction.ts";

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
let r = await flushPending(store, LINK, async () => { throw new Error(OFFLINE); }, isPassingError);
check("offline: nothing sent, both kept", r.sent === 0 && r.left.length === 2 && readPending(store, LINK).length === 2);

// Back online: sent in the order tapped, queue emptied
r = await flushPending(store, LINK, async (p) => { sent.push(p); return { done: {}, already: false }; }, isPassingError);
check("online: both sent", r.sent === 2 && r.left.length === 0 && readPending(store, LINK).length === 0);
check("in the order tapped (dose first)", sent[0]?.itemId === "med1" && sent[1]?.itemId === "dinner");
check("with the amount and the reading", sent[1]?.amount === "some" && sent[0]?.glucose === 140);
check("storage key removed when empty", mem.size === 0);

// Signal drops halfway: the first goes, the second stays
addPending(store, LINK, dinner); addPending(store, LINK, dose);
sent = [];
let calls = 0;
r = await flushPending(store, LINK, async (p) => { if (calls++ > 0) throw new Error(OFFLINE); sent.push(p); return {}; }, isPassingError);
check("signal lost halfway: one sent, one kept", r.sent === 1 && r.left.length === 1 && r.left[0].itemId === "med1");

// The server says no (link ended): dropped and reported, the rest still sent
addPending(store, LINK, { ...dinner, at: now - 50e3 });
r = await flushPending(store, LINK, async (p) => {
  if (p.kind === "feeding") throw new Error("This link isn't active anymore, so check-offs can't be saved.");
  return {};
}, isPassingError);
check("refused one reported and dropped, the other sent", r.refused.length === 1 && r.refused[0].entry.itemId === "dinner" &&
  r.sent === 1 && readPending(store, LINK).length === 0);

// A tap made while the queue is sending stays queued
addPending(store, LINK, dinner);
sent = [];
r = await flushPending(store, LINK, async (p) => { sent.push(p); if (sent.length === 1) addPending(store, LINK, { ...dose, at: Date.now() }); return {}; }, isPassingError);
check("a tap during sending isn't lost (sent in the same go)", sent.some((p) => p.itemId === "med1") && readPending(store, LINK).length === 0);
addPending(store, LINK, dose);
removePending(store, LINK, pendingKey(dose));
check("removePending takes it off", readPending(store, LINK).length === 0);

// Old ones (from a page left closed for days) are dropped, not sent; kept 3
// days (the server takes them that long, Fresh list 17 L1)
addPending(store, LINK, { ...dinner, at: now - 3 * 86400e3 - 1000 });
check("a check-off queued over 3 days ago is dropped", readPending(store, LINK).length === 0);
addPending(store, LINK, { ...dinner, at: now - 2 * 86400e3 });
check("one from 2 days ago is kept", readPending(store, LINK).length === 1);
removePending(store, LINK, pendingKey(dinner));
mem.set(`petbindr-link-pending:${LINK}`, "{not json");
check("broken storage reads as empty", readPending(store, LINK).length === 0);

// Fresh list 17 L1 (review #6)
const serverError = (status?: string, httpStatus = 500) => Object.assign(new Error("Something went wrong. Please try again."), { status, httpStatus });
check("OFFLINE_MESSAGE is the no-signal text", OFFLINE === OFFLINE_MESSAGE);
for (const [label, e] of [["INTERNAL", serverError("INTERNAL")], ["a bare 503", serverError(undefined, 503)],
  ["rate limited (429)", serverError(undefined, 429)], ["UNAVAILABLE (cold start)", serverError("UNAVAILABLE", 503)]] as const) {
  addPending(store, LINK, dinner);
  r = await flushPending(store, LINK, async () => { throw e; }, isPassingError);
  check(`a passing server error (${label}) keeps it`, r.left.length === 1 && r.refused.length === 0);
}
removePending(store, LINK, pendingKey(dinner));

// "already": someone else's first (reported, a reading said lost), or this link's own earlier send (quiet)
addPending(store, LINK, dose); addPending(store, LINK, { ...dinner, label: "Rex: Dinner (6:00 PM)" });
r = await flushPending(store, LINK, async (p) => p.kind === "medication"
  ? { already: true, mine: false, done: { by: "Jordan" } } : { already: true, mine: true, done: { by: "Tyler" } }, isPassingError);
check("someone else's first: reported with the reading lost", r.already.length === 1 && r.already[0].by === "Jordan" &&
  r.already[0].glucoseLost === true && r.saved.length === 1 && r.saved[0].itemId === "dinner");
const notes = flushNotes(r, "Ruth");
check("note names who and the reading", notes.length === 1 && /already checked off by Jordan/.test(notes[0]) && /glucose reading/.test(notes[0]));
check("…told to tell the owner directly, not in an update (none after the link ends)", /tell Ruth directly/.test(notes[0]) && !/in an update/.test(notes[0]));
check("refused note names the row", /^Rex: Dinner \(6:00 PM\) made without a signal couldn't be saved: Link ended\. Let Ruth know\.$/.test(
  flushNotes({ refused: [{ entry: { ...dinner, label: "Rex: Dinner (6:00 PM)" }, message: "Link ended." }], already: [] }, "Ruth")[0]));

// A second tap on the same row while the queue sends is kept (it replaced the
// one being sent; it used to be deleted with it)
addPending(store, LINK, dinner);
sent = [];
r = await flushPending(store, LINK, async (p) => {
  sent.push(p);
  if (sent.length === 1) addPending(store, LINK, { ...dinner, amount: "some" });
  return {};
}, isPassingError);
check("second tap while sending: sent too", sent.length === 2 && sent[1].amount === "some" && readPending(store, LINK).length === 0);

// Undo on a queued row: queued as an Undo (it may have arrived), not just dropped
addPending(store, LINK, dose);
undoPending(store, LINK, dose, now);
let list = readPending(store, LINK);
check("undo replaces it with an Undo", list.length === 1 && list[0].undo === true && list[0].glucose === undefined);
check("the row no longer shows it queued", queuedCheckOffs(list).length === 0);
sent = [];
r = await flushPending(store, LINK, async (p) => { sent.push(p); return { undone: false }; }, isPassingError);
check("the Undo is sent, then gone", sent.length === 1 && sent[0].undo === true && readPending(store, LINK).length === 0 && r.saved.length === 0);
undoPending(store, LINK, dose, now);
r = await flushPending(store, LINK, async () => { throw new Error(OFFLINE); }, isPassingError);
check("an Undo with no signal waits too", r.left.length === 1 && r.left[0].undo === true);
addPending(store, LINK, { ...dose, at: now });
list = readPending(store, LINK);
check("tapping again after Undo puts the check-off back", list.length === 1 && !list[0].undo);
removePending(store, LINK, pendingKey(dose));

// Resending one that did arrive answers "already" on the server: functions
// scripts/link-one-log-test.cjs (tests/run-all.sh link-one-log)

console.log(`\n${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
