// Emulator test for the dose-time stamps (review fl59 #19, Fresh list 61 item 12): what is
// stored when a medication's times are added, moved and removed, with the real Firestore
// rules from the app repo.
//   Part 1, the website for real: `medicationChanges` (app/app/care.ts) builds each save, a
//   signed-in co-owner writes it, and the stored document is read back.
//   Part 2, the app by hand: the shapes `MedicationStore.stampTimes` writes, copied from the
//   Swift (it can't be run from Node). This covers the rules and the round trip of those
//   shapes, NOT the Swift code that builds them: `LateRule.timeEdit` has scripts/late-rule-test.swift
//   in the app repo; `stampTimes` itself and its callers' wiring stay without a test.
// Run from the PetBindr repo:
//   PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH firebase emulators:exec --only auth,firestore \
//     --project demo-petbindr "node ../petbindr-site/scripts/web-stamps-rules-test.mts '$PWD/functions'"
import { createRequire } from "node:module";
import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, doc, getDoc, updateDoc, deleteField, Timestamp } from "firebase/firestore";
import { medicationChanges, stampKeyWrites, timesTaken, type Medication } from "../app/app/care.ts";

const fns = process.argv[2];
const require = createRequire(fns + "/index.js");
const { initializeApp: adminInit } = require("firebase-admin/app");
const { getFirestore: adminDb, FieldValue: AdminFieldValue } = require("firebase-admin/firestore");

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
const PROJECT = "demo-petbindr";
const admin = adminDb(adminInit({ projectId: PROJECT }, "admin"));

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const denied = async (label: string, p: Promise<unknown>) => {
  try { await p; check(`${label} (was allowed)`, false); } catch (e) { check(label, String((e as { code?: string }).code).includes("permission-denied")); }
};

// Today on this machine's clock: 8:00 has passed at every save below, 2 PM and later haven't
const today = new Date();
const at = (h: number, m = 0) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m);
const clock = (h: number) => new Date(2026, 0, 1, h); // a stored dose time: only its clock time counts

const app = initializeApp({ apiKey: "demo-key", projectId: PROJECT });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const { user } = await createUserWithEmailAndPassword(auth, `casey${Date.now()}@example.test`, "secret-123");

await admin.doc("pets/rex").set({ id: "rex", ownerId: "owner", coOwnerIds: [user.uid], name: "Rex", species: "Dog", isDeceased: false });
await admin.doc("pets/other").set({ id: "other", ownerId: "stranger", coOwnerIds: [], name: "Nope", isDeceased: false });
const whole = { petId: "rex", medicationName: "Apoquel", dosage: "5 mg", frequency: "Twice Daily", isActive: true,
  scheduledTimes: [clock(8), clock(20)], startDate: new Date(2026, 0, 1), notes: "" };
await admin.doc("pets/rex/medicationSchedules/m1").set({ id: "m1", ...whole });
await admin.doc("pets/rex/medicationSchedules/m2").set({ id: "m2", ...whole });
await admin.doc("pets/rex/medicationSchedules/m3").set({ id: "m3", ...whole });
await admin.doc("pets/other/medicationSchedules/x1").set({ id: "x1", ...whole, petId: "other" });

type StampMap = Record<string, { at?: Timestamp; from?: Timestamp; fromKey?: string }>;
type Stored = { scheduledTimes: Timestamp[]; isActive: boolean; pausedAt?: Timestamp; timesAdded?: StampMap; timesRemoved?: StampMap };
const ref = doc(db, "pets/rex/medicationSchedules/m1");
const read = async (): Promise<Stored> => (await getDoc(ref)).data() as Stored;
const keys = (m?: StampMap) => Object.keys(m || {}).sort().join();
const isAt = (t: Timestamp | undefined, d: Date) => t instanceof Timestamp && t.toMillis() === d.getTime();
/** Every entry is { at, from? } with times, the shape the app's reader takes */
const wellFormed = (m?: StampMap) => Object.values(m || {}).every((v) => v.at instanceof Timestamp
  && Object.keys(v).every((k) => k === "at" || k === "from" || k === "fromKey") && (!("from" in v) || v.from instanceof Timestamp)
  && (!("fromKey" in v) || /^([01]\d|2[0-3])[0-5]\d$/.test(String(v.fromKey))));

/** One save as the website makes it: read, edit the times, write `medicationChanges`, read back */
async function save(times: Date[] | null, now: Date, extra: Partial<Medication> = {}): Promise<{ changes: Record<string, unknown>; stored: Stored }> {
  const current = { id: "m1", ...(await getDoc(ref)).data() } as Medication;
  const mine = { ...current, ...(times ? { scheduledTimes: times } : {}), ...extra };
  const changes = medicationChanges(current, mine, current, deleteField, now);
  await updateDoc(ref, stampKeyWrites(changes, current, deleteField)); // as CareEditor (list 67 #6)
  return { changes, stored: await read() };
}

// ---------- Part 1: the website's own saves ----------
let s = (await save([clock(8), clock(14), clock(20)], at(12))).stored;
check("site, a time added: only it is stamped, with a time and no old time",
  keys(s.timesAdded) === "1400" && isAt(s.timesAdded!["1400"].at, at(12)) && !("from" in s.timesAdded!["1400"]) && s.scheduledTimes.length === 3);
check("... nothing noted as removed", keys(s.timesRemoved) === "");

s = (await save([clock(9), clock(14), clock(20)], at(12, 5))).stored;
check("site, a missed dose moved (8:00 to 9:00): the new time keeps the old one",
  keys(s.timesAdded) === "0900,1400" && isAt(s.timesAdded!["0900"].at, at(12, 5)) && isAt(s.timesAdded!["0900"].from, at(8)));
check("... the earlier stamp is still there, unchanged", isAt(s.timesAdded!["1400"].at, at(12)));
check("... and the old time is noted as removed", keys(s.timesRemoved) === "0800" && isAt(s.timesRemoved!["0800"].at, at(12, 5)));

s = (await save([clock(9), clock(14)], at(12, 10))).stored;
check("site, a time removed before it was owed (8:00 PM): noted without an old time",
  keys(s.timesRemoved) === "0800,2000" && isAt(s.timesRemoved!["2000"].at, at(12, 10)) && !("from" in s.timesRemoved!["2000"]));
check("... the stamps of the times still on it stay", keys(s.timesAdded) === "0900,1400" && s.scheduledTimes.length === 2);

s = (await save([clock(14)], at(12, 15))).stored;
// 2:00 PM was added today after the 8:00 miss and carries no old time: it takes the miss over
// ("add a time, save, remove the missed one", review fl60 #11), so the removal note has none
check("site, the missed dose's time removed: its stamp goes and the miss passes to the time added after it",
  keys(s.timesAdded) === "1400" && isAt(s.timesAdded!["1400"].at, at(12)) && isAt(s.timesAdded!["1400"].from, at(8))
  && isAt(s.timesRemoved!["0900"]?.at, at(12, 15)) && !("from" in s.timesRemoved!["0900"]));

s = (await save([clock(9), clock(14)], at(12, 20))).stored;
check("site, that time put back the same day: stamped as added, the miss stays where it went",
  keys(s.timesAdded) === "0900,1400" && isAt(s.timesAdded!["0900"].at, at(12, 20)) && !("from" in s.timesAdded!["0900"]) && isAt(s.timesAdded!["1400"].from, at(8)));
// 9:00 had been moved there from 8:00: its note keeps that, for a chain of moves through it (review fl63 i-4)
check("... its removal note keeps only its old key, the others stay", keys(s.timesRemoved) === "0800,0900,2000"
  && isAt(s.timesRemoved!["0900"].at, at(12, 15)) && s.timesRemoved!["0900"].fromKey === "0800" && !("from" in s.timesRemoved!["0900"]));

// The other order, on its own medication: remove the missed 8:00 with nothing to take it, put it back
const ref3 = doc(db, "pets/rex/medicationSchedules/m3");
{
  const step = async (times: Date[], now: Date) => {
    const current = { id: "m3", ...(await getDoc(ref3)).data() } as Medication;
    await updateDoc(ref3, stampKeyWrites(medicationChanges(current, { ...current, scheduledTimes: times }, current, deleteField, now), current, deleteField));
    return (await getDoc(ref3)).data() as Stored;
  };
  let t = await step([clock(20)], at(12));
  check("site, a missed time removed with no other time to take it: the removal keeps the miss",
    keys(t.timesAdded) === "" && keys(t.timesRemoved) === "0800" && isAt(t.timesRemoved!["0800"].from, at(8)));
  t = await step([clock(8), clock(20)], at(12, 5));
  check("... put back: the time is from the missed 8:00 again and the note is gone",
    keys(t.timesAdded) === "0800" && isAt(t.timesAdded!["0800"].at, at(12, 5)) && isAt(t.timesAdded!["0800"].from, at(8)) && keys(t.timesRemoved) === "");
}

let r = await save(null, at(12, 25), { isActive: false });
check("site, paused: pausedAt a time, the stamps untouched",
  isAt(r.stored.pausedAt, at(12, 25)) && r.stored.isActive === false && !("timesAdded" in r.changes) && keys(r.stored.timesAdded) === "0900,1400");
const beforeResume = r.stored.timesAdded!;
r = await save(null, at(12, 30), { isActive: true });
// D12 (list 83): a resume stamps only the times whose last dose fell inside the pause; this
// one ran 12:25-12:30 with none in it, so the stamps stay as they were and the pause is recorded
check("site, turned back on: pausedAt removed, the pause recorded, no dose inside it so nothing stamped anew (D12)",
  !("pausedAt" in r.stored) && keys(r.stored.timesAdded) === "0900,1400"
  && isAt(r.stored.timesAdded!["0900"].at, at(12, 20)) && isAt(beforeResume["0900"].at, at(12, 20))
  && isAt(r.stored.timesAdded!["1400"].from, at(8))
  && Array.isArray((r.stored as { pauses?: unknown[] }).pauses) && (r.stored as { pauses: unknown[] }).pauses.length === 1);
s = r.stored;
check("every stored stamp is { at, from? } with times", wellFormed(s.timesAdded) && wellFormed(s.timesRemoved) && keys(s.timesRemoved) !== "");

await denied("site: the same save on another family's medication is refused",
  updateDoc(doc(db, "pets/other/medicationSchedules/x1"), medicationChanges({ id: "x1", ...whole }, { id: "x1", ...whole, scheduledTimes: [clock(8)] }, { id: "x1", ...whole }, deleteField, at(12))));

// ---------- Part 2: the app's shapes before list 67 (maps written whole; older builds still write them) ----------
// { at: Timestamp, from?: Timestamp } per time key, both maps written whole, beside
// scheduledTimes and timesZoneRead (save) or isActive and pausedAt (turned back on)
const T = (d: Date) => Timestamp.fromDate(d);
const ref2 = doc(db, "pets/rex/medicationSchedules/m2");
const zone = "America/Los_Angeles";
const tryWrite = async (label: string, data: Record<string, unknown>) => {
  try { await updateDoc(ref2, data); check(label, true); } catch (e) { check(`${label} (${(e as { code?: string }).code})`, false); }
};
await tryWrite("app shape, a time added", { scheduledTimes: [T(clock(8)), T(clock(14)), T(clock(20))], timesZoneRead: zone,
  timesAdded: { "1400": { at: T(at(12)) } }, timesRemoved: {} });
await tryWrite("app shape, a dose moved", { scheduledTimes: [T(clock(9)), T(clock(14)), T(clock(20))], timesZoneRead: zone,
  timesAdded: { "0900": { at: T(at(12, 5)), from: T(at(8)) }, "1400": { at: T(at(12)) } }, timesRemoved: { "0800": { at: T(at(12, 5)) } } });
await tryWrite("app shape, a time removed (only the removal)", { scheduledTimes: [T(clock(14)), T(clock(20))], timesZoneRead: zone,
  timesAdded: { "1400": { at: T(at(12)) } }, timesRemoved: { "0800": { at: T(at(12, 5)) }, "0900": { at: T(at(12, 15)), from: T(at(8)) } } });
let m2 = (await getDoc(ref2)).data() as Stored;
check("... stored whole: the map is replaced, not merged", keys(m2.timesAdded) === "1400" && keys(m2.timesRemoved) === "0800,0900"
  && isAt(m2.timesRemoved!["0900"].from, at(8)) && wellFormed(m2.timesAdded) && wellFormed(m2.timesRemoved));
await tryWrite("app shape, paused", { isActive: false, pausedAt: T(at(12, 25)) });
await tryWrite("app shape, turned back on", { isActive: true, pausedAt: deleteField(),
  timesAdded: { "1400": { at: T(at(12, 30)) }, "2000": { at: T(at(12, 30)) } }, timesRemoved: { "0800": { at: T(at(12, 5)) } } });
m2 = (await getDoc(ref2)).data() as Stored;
check("... pausedAt gone, both maps as written", !("pausedAt" in m2) && keys(m2.timesAdded) === "1400,2000" && keys(m2.timesRemoved) === "0800");
// The site reads what the app wrote: its next save builds on the app's stamps
const fromApp = { id: "m2", ...(await getDoc(ref2)).data() } as Medication;
const next = medicationChanges(fromApp, { ...fromApp, scheduledTimes: [clock(14)] }, fromApp, deleteField, at(12, 40));
await tryWrite("the site's save over the app's stamps goes through", next);
m2 = (await getDoc(ref2)).data() as Stored;
check("... it keeps the app's stamp and removal note and adds its own",
  keys(m2.timesAdded) === "1400" && isAt(m2.timesAdded!["1400"].at, at(12, 30)) && keys(m2.timesRemoved) === "0800,2000" && isAt(m2.timesRemoved!["0800"].at, at(12, 5)));

const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i).padStart(4, "0"), { at: T(at(12)) }]));
// ---------- Part 3 (list 67 #6, review fl66 i-2): saves key by key, from a stale copy ----------
// Phone A's copy is read, then phone B (the server, here) puts 8:00 back with its miss and notes 6:30's removal;
// A, still on its old copy (offline), takes 8:00 PM off. Written whole, A's save dropped B's stamp and note.
const ref4 = doc(db, "pets/rex/medicationSchedules/m4");
await admin.doc("pets/rex/medicationSchedules/m4").set({ id: "m4", ...whole, scheduledTimes: [clock(8), clock(14), clock(20)],
  timesAdded: { "1400": { at: at(12) }, "0700": { at: at(7, 30) } }, timesRemoved: { "0600": { at: at(7) } } });
{
  const stale = { id: "m4", ...(await getDoc(ref4)).data() } as Medication;
  await admin.doc("pets/rex/medicationSchedules/m4").update({ "timesAdded.0800": { at: at(12, 45), from: at(8) }, "timesRemoved.0630": { at: at(12, 40), from: at(6, 30) } });
  const changes = medicationChanges(stale, { ...stale, scheduledTimes: [clock(8), clock(14)] }, stale, deleteField, at(12, 50));
  const writes = stampKeyWrites(changes, stale, deleteField);
  check("site, stale copy: only changed keys are written (the stray 0700 deleted, 2000's note set)",
    Object.keys(writes).filter((k) => k.startsWith("times")).sort().join() === "timesAdded.0700,timesRemoved.2000");
  await updateDoc(ref4, writes);
  const m4 = (await getDoc(ref4)).data() as Stored;
  check("... phone B's stamp (8:00 put back) and removal note stay", isAt(m4.timesAdded!["0800"]?.from, at(8)) && isAt(m4.timesRemoved!["0630"]?.from, at(6, 30)));
  check("... A's own changes landed", keys(m4.timesAdded) === "0800,1400" && keys(m4.timesRemoved) === "0600,0630,2000" && wellFormed(m4.timesAdded) && wellFormed(m4.timesRemoved));
}
// The app's shape (MedicationStore.stampTimes since list 67 #6): `timesAdded.<key>` / `timesRemoved.<key>` paths, a
// delete for a key gone, beside scheduledTimes and timesZoneRead
await tryWrite("app shape, key by key: a time moved", { scheduledTimes: [T(clock(9)), T(clock(14))], timesZoneRead: zone,
  "timesAdded.0900": { at: T(at(12, 45)), from: T(at(8)), fromKey: "0800" }, "timesAdded.2000": deleteField(),
  "timesRemoved.0800": { at: T(at(12, 45)) } });
m2 = (await getDoc(ref2)).data() as Stored;
check("... merged into the stored maps", keys(m2.timesAdded) === "0900,1400" && m2.timesAdded!["0900"].fromKey === "0800"
  && keys(m2.timesRemoved) === "0800,2000" && wellFormed(m2.timesAdded) && wellFormed(m2.timesRemoved));
await denied("key by key: a 201st removal note is refused (the rules read the map as merged)",
  updateDoc(ref2, { timesRemoved: many(200) }).then(() => updateDoc(ref2, { "timesRemoved.9999": { at: T(at(12)) } })));

// ---------- Part 4 (list 69): a stamp map stored as null (a hand edit) ----------
// #7, review fl68 L-1: the dose photo's write (PendingPhotoUploads.setIfUnchanged) set only photoPath, which the
// rules refuse while a map is null; it now deletes the null field with it (LateRule.stampFieldsToDelete)
{
  const ref5 = doc(db, "pets/rex/medicationSchedules/m5");
  await admin.doc("pets/rex/medicationSchedules/m5").set({ id: "m5", ...whole, timesAdded: null, timesRemoved: null });
  // List 70 #6: the rules now let a save that leaves the null untouched through (stampMapOrUntouched)
  await updateDoc(ref5, { photoPath: "pets/rex/medicationSchedules/m5/b.jpg" })
    .then(() => check("fl70 #6 photo write (photoPath alone) while timesAdded is null: allowed now", true), () => check("fl70 #6 photo write (photoPath alone) while timesAdded is null: allowed now", false));
  await updateDoc(ref5, { photoPath: "pets/rex/medicationSchedules/m5/a.jpg", timesAdded: deleteField(), timesRemoved: deleteField() })
    .then(() => check("#7 photo write deleting the null maps: allowed", true), () => check("#7 photo write deleting the null maps: allowed", false));
  const m5 = (await admin.doc("pets/rex/medicationSchedules/m5").get()).data();
  check("... the photo is set and both fields are gone", m5.photoPath === "pets/rex/medicationSchedules/m5/a.jpg" && !("timesAdded" in m5) && !("timesRemoved" in m5));
}
// #8, review fl68 L-2: a copy read while timesAdded was null, then another phone writes a map there; the save from
// the old copy wrote the field whole and dropped that phone's stamp. Its stamps now go key by key, and a key
// write turns a stored null into a map (so the app and the site need no whole write when they add a stamp)
{
  const ref6 = doc(db, "pets/rex/medicationSchedules/m6");
  await admin.doc("pets/rex/medicationSchedules/m6").set({ id: "m6", ...whole, timesAdded: null });
  const stale = { id: "m6", ...(await getDoc(ref6)).data() } as Medication;
  await admin.doc("pets/rex/medicationSchedules/m6").update({ timesAdded: { "0800": { at: at(12, 45), from: at(7) } } });
  const changes = medicationChanges(stale, { ...stale, scheduledTimes: [clock(8), clock(14), clock(20)] }, stale, deleteField, at(12, 50));
  const writes = stampKeyWrites(changes, stale, deleteField);
  check("#8 site, stale null copy adding 2 PM: written key by key", "timesAdded.1400" in writes && !("timesAdded" in writes));
  await updateDoc(ref6, writes).then(() => check("#8 ... allowed", true), () => check("#8 ... allowed", false));
  const m6 = (await getDoc(ref6)).data() as Stored;
  check("#8 ... the other phone's 8:00 stamp stays beside the new 2 PM one", keys(m6.timesAdded) === "0800,1400" && isAt(m6.timesAdded!["0800"].from, at(7)) && wellFormed(m6.timesAdded));
  // The app's shape on a null still there: a key write is allowed and leaves a map
  await admin.doc("pets/rex/medicationSchedules/m6").update({ timesAdded: null });
  await updateDoc(ref6, { scheduledTimes: [T(clock(8)), T(clock(14))], timesZoneRead: zone, "timesAdded.1400": { at: T(at(12, 55)) } })
    .then(() => check("#8 app shape: a key write on a stored null is allowed", true), () => check("#8 app shape: a key write on a stored null is allowed", false));
  check("... and stores a map of that key", keys(((await getDoc(ref6)).data() as Stored).timesAdded) === "1400");
  // Nothing to add: a key delete leaves the null (so that case still deletes the field whole)
  await admin.doc("pets/rex/medicationSchedules/m6").update({ timesAdded: null });
  await admin.doc("pets/rex/medicationSchedules/m6").update({ "timesAdded.1400": AdminFieldValue.delete() });
  check("... a key delete leaves a null in place (why a save adding nothing deletes the field)", ((await admin.doc("pets/rex/medicationSchedules/m6").get()).data()).timesAdded === null);
}

// ---------- Part 5 (list 70 #6-8, review fl69 L-1..L-3): a stale null copy, a save adding no stamp ----------
// The copy was read while timesAdded was null; another phone then wrote a map. A dose edit (no stamp to add)
// deleted the field whole and dropped that map. Now it writes nothing there; the rules let an untouched null stay.
{
  const ref7 = doc(db, "pets/rex/medicationSchedules/m7");
  await admin.doc("pets/rex/medicationSchedules/m7").set({ id: "m7", ...whole, scheduledTimes: [clock(8), clock(14)], timesAdded: null, timesRemoved: null });
  const stale = { id: "m7", ...(await getDoc(ref7)).data() } as Medication;
  const dose = stampKeyWrites(medicationChanges(stale, { ...stale, dosage: "9 mg" }, stale, deleteField, at(12, 50)), stale, deleteField);
  check("fl70 #8 site, stale null copy, a dose edit: no stamp field written", !Object.keys(dose).some((k) => k.startsWith("times")));
  await updateDoc(ref7, dose).then(() => check("fl70 #6 ... allowed with the nulls still there", true), () => check("fl70 #6 ... allowed with the nulls still there", false));
  const kept = (await admin.doc("pets/rex/medicationSchedules/m7").get()).data();
  check("fl70 #6 ... the nulls stay, the dose saved", kept.timesAdded === null && kept.timesRemoved === null && kept.dosage === "9 mg");
  await admin.doc("pets/rex/medicationSchedules/m7").update({ timesAdded: { "0800": { at: at(12, 45), from: at(7) }, "1400": { at: at(12, 46) } } });
  await updateDoc(ref7, dose);
  const m7 = (await getDoc(ref7)).data() as Stored;
  check("fl70 #8 ... the other phone's map stays (it was deleted whole)", keys(m7.timesAdded) === "0800,1400" && isAt(m7.timesAdded!["0800"].from, at(7)));
  // #7: the same stale copy takes 2 PM off: its stamp on the server goes key by key, 8:00's stays
  const changes = medicationChanges(stale, { ...stale, scheduledTimes: [clock(8)] }, stale, deleteField, at(12, 55));
  const off = stampKeyWrites(changes, stale, deleteField, at(12, 55), timesTaken(stale, { ...stale, scheduledTimes: [clock(8)] }));
  check("fl70 #7 site, stale null copy taking 2 PM off: timesAdded.1400 deleted key by key, no whole write",
    off["timesAdded.1400"] !== undefined && !("timesAdded" in off));
  await updateDoc(ref7, off).then(() => check("fl70 #7 ... allowed", true), () => check("fl70 #7 ... allowed", false));
  const m7b = (await getDoc(ref7)).data() as Stored;
  check("fl70 #7 ... 2 PM's stamp gone, 8:00's stays", keys(m7b.timesAdded) === "0800");
}

// The rules on the two maps: a map of at most 200 entries, or absent
await denied("timesRemoved a list: refused", updateDoc(ref2, { timesRemoved: [{ at: T(at(12)) }] }));
await denied("timesRemoved a time: refused", updateDoc(ref2, { timesRemoved: T(at(12)) }));
await denied("timesAdded a string: refused", updateDoc(ref2, { timesAdded: "1400" }));
await denied("timesRemoved with 201 entries: refused", updateDoc(ref2, { timesRemoved: many(201) }));
await tryWrite("timesRemoved with 200 entries", { timesRemoved: many(200) });
await tryWrite("both maps removed", { timesAdded: deleteField(), timesRemoved: deleteField() });

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
