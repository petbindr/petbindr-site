// Emulator test for the meal stamps (review fl61 #16, Fresh list 62 item 12): what is stored
// when meals are added, moved, removed and put back on the website, with the real Firestore
// rules from the app repo. `feedingChanges` and `mealMoves` (app/app/care.ts) build each save
// as CareEditor does, a signed-in co-owner writes it, and the stored document is read back.
// The app's own writes (`FeedingStore`) are covered as shapes in the app repo's
// functions/scripts/rules-fl61-removed-stamps-test.mjs, not here.
// Run from the PetBindr repo:
//   PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH firebase emulators:exec --only auth,firestore \
//     --project demo-petbindr "node ../petbindr-site/scripts/web-feeding-rules-test.mts '$PWD/functions'"
import { createRequire } from "node:module";
import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, updateDoc, deleteField, Timestamp, type DocumentReference } from "firebase/firestore";
import { feedingChanges, mealMoves, timeAt, type Meal, type Schedule } from "../app/app/care.ts";

const fns = process.argv[2];
const require = createRequire(fns + "/index.js");
const { initializeApp: adminInit } = require("firebase-admin/app");
const { getFirestore: adminDb } = require("firebase-admin/firestore");

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
const PROJECT = "demo-petbindr";
const admin = adminDb(adminInit({ projectId: PROJECT }, "admin"));
const DEBUG = !!process.env.DEBUG;

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const denied = async (label: string, p: Promise<unknown>) => {
  try { await p; check(`${label} (was allowed)`, false); } catch (e) { check(label, String((e as { code?: string }).code).includes("permission-denied")); }
};

// Today on this machine's clock, which is also the clock the meal times are on
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const today = new Date();
const at = (h: number, m = 0) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m);
const meal = (id: string, hhmm: string, now: Date): Meal => ({ id, time: timeAt(hhmm, undefined, now, zone)!, portion: "1 cup" });

const app = initializeApp({ apiKey: "demo-key", projectId: PROJECT });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const { user } = await createUserWithEmailAndPassword(auth, `casey${Date.now()}@example.test`, "secret-123");

for (const id of ["rex", "bo", "cy"]) await admin.doc(`pets/${id}`).set({ id, ownerId: "owner", coOwnerIds: [user.uid], name: id, species: "Dog", isDeceased: false });
await admin.doc("pets/other").set({ id: "other", ownerId: "stranger", coOwnerIds: [], name: "Nope", isDeceased: false });
await admin.doc("pets/other/feedingSchedule/schedule").set({ feedingInfo: { foodName: "Kibble", defaultPortion: "" }, scheduleItems: [] });

type Note = { at?: Timestamp; from?: Timestamp; time?: string; took?: boolean };
type Stored = { scheduleItems: { id: string; time: Timestamp }[]; timesZoneRead?: string; mealAdded?: Record<string, Timestamp>;
  mealMoves?: Record<string, Note>; mealRemoved?: Record<string, Note> };
const keys = (m?: Record<string, unknown>) => Object.keys(m || {}).sort().join();
const isAt = (t: Timestamp | undefined, d: Date) => t instanceof Timestamp && t.toMillis() === d.getTime();
const show = (s: Stored) => JSON.stringify(s, (_k, v) => (v && typeof v === "object" && typeof v.seconds === "number" ? new Date(v.seconds * 1000).toTimeString().slice(0, 5) : v));

/** One save as CareEditor makes it: read, edit the meals, write `feedingChanges` (with
 *  `mealMoves` when the list changed), read back */
async function save(ref: DocumentReference, edit: (meals: Meal[]) => Meal[], now: Date, fed: string[] = []): Promise<Stored> {
  const snap = await getDoc(ref);
  const current = (snap.exists() ? snap.data() : null) as Schedule;
  const meals = edit([...(current?.scheduleItems || [])]);
  const out = feedingChanges(current, { feedingInfo: current?.feedingInfo || { foodName: "Kibble" }, scheduleItems: meals, mealDays: current?.mealDays },
    current, deleteField, now, zone, () => true, new Set(fed));
  if (DEBUG) console.log("  write", Object.keys(out.create || out.update || {}).join());
  if (out.create) await setDoc(ref, { ...out.create, timesZoneRead: zone });
  else if (out.update && Object.keys(out.update).length) {
    await updateDoc(ref, "scheduleItems" in out.update ? { ...out.update, timesZoneRead: zone, ...mealMoves(current, meals, current, zone, now) } : out.update);
  }
  const stored = (await getDoc(ref)).data() as Stored;
  if (DEBUG) console.log("  stored", show(stored));
  return stored;
}
const retime = (id: string, hhmm: string, now: Date) => (meals: Meal[]) => meals.map((m) => (m.id === id ? { ...m, time: timeAt(hhmm, m.time, now, zone)! } : m));

// Stored in clock order since list 63 O5 (O4 finding 3)
const hhmm = (s: Stored) => s.scheduleItems.map((m) => `${m.id}@${m.time.toDate().toTimeString().slice(0, 5)}`).join();
/** Every stamp has the shape the app reads: mealAdded a time; mealMoves { at, time, from?, took? };
 *  mealRemoved { at, time, from? } */
const wellFormed = (s: Stored) => Object.values(s.mealAdded || {}).every((v) => v instanceof Timestamp)
  && Object.values(s.mealMoves || {}).every((v) => v.at instanceof Timestamp && typeof v.time === "string" && (!("from" in v) || v.from instanceof Timestamp)
    && (!("took" in v) || v.took === true) && Object.keys(v).every((k) => ["at", "time", "from", "took"].includes(k)))
  && Object.values(s.mealRemoved || {}).every((v) => v.at instanceof Timestamp && typeof v.time === "string" && (!("from" in v) || v.from instanceof Timestamp)
    && Object.keys(v).every((k) => ["at", "time", "from"].includes(k)));

// ---------- The website's own saves, one schedule through a day ----------
const ref = doc(db, "pets/rex/feedingSchedule/schedule");
let s = await save(ref, () => [meal("am", "08:00", at(7)), meal("pm", "20:00", at(7))], at(7));
check("site, a first schedule: every meal stamped as added, the clock noted",
  hhmm(s) === "am@08:00,pm@20:00" && keys(s.mealAdded) === "am,pm" && isAt(s.mealAdded!.am, at(7)) && s.timesZoneRead === zone && !s.mealMoves && !s.mealRemoved);

s = await save(ref, (m) => [...m, meal("mid", "14:00", at(12))], at(12));
check("site, a meal added: only it is stamped", keys(s.mealAdded) === "am,mid,pm" && isAt(s.mealAdded!.mid, at(12)) && isAt(s.mealAdded!.am, at(7)) && !s.mealMoves && !s.mealRemoved);

s = await save(ref, retime("am", "09:00", at(12, 5)), at(12, 5));
check("site, a missed meal moved (8:00 to 9:00): the move keeps the old time",
  hhmm(s) === "am@09:00,mid@14:00,pm@20:00" && keys(s.mealMoves) === "am" && isAt(s.mealMoves!.am.at, at(12, 5)) && s.mealMoves!.am.time === "09:00"
  && isAt(s.mealMoves!.am.from, at(8)) && !("took" in s.mealMoves!.am));
check("... the added stamps are untouched", isAt(s.mealAdded!.am, at(7)) && isAt(s.mealAdded!.mid, at(12)));

s = await save(ref, (m) => m.filter((x) => x.id !== "pm"), at(12, 10));
check("site, a meal removed before it was owed (8:00 PM): noted with its time and no old time",
  hhmm(s) === "am@09:00,mid@14:00" && keys(s.mealRemoved) === "pm" && isAt(s.mealRemoved!.pm.at, at(12, 10)) && s.mealRemoved!.pm.time === "20:00" && !("from" in s.mealRemoved!.pm));

s = await save(ref, (m) => m.filter((x) => x.id !== "am"), at(12, 15));
// "mid" was added today after the 8:00 miss: it takes the miss over (review fl60 #11), so the removal note has no old time
check("site, the missed meal removed: its miss passes to the meal added after it",
  hhmm(s) === "mid@14:00" && keys(s.mealRemoved) === "am,pm" && isAt(s.mealRemoved!.am.at, at(12, 15)) && s.mealRemoved!.am.time === "09:00" && !("from" in s.mealRemoved!.am)
  && isAt(s.mealMoves!.mid?.at, at(12)) && s.mealMoves!.mid.time === "14:00" && isAt(s.mealMoves!.mid.from, at(8)));

s = await save(ref, retime("mid", "15:00", at(12, 20)), at(12, 20));
check("site, that meal retimed the same day: it keeps the miss, marked took (list 62 O2)",
  hhmm(s) === "mid@15:00" && isAt(s.mealMoves!.mid.at, at(12, 20)) && s.mealMoves!.mid.time === "15:00" && isAt(s.mealMoves!.mid.from, at(8)) && s.mealMoves!.mid.took === true);
check("... the removal notes stay as they were", keys(s.mealRemoved) === "am,pm" && !("from" in s.mealRemoved!.am));

s = await save(ref, (m) => [...m, meal("am2", "08:00", at(12, 25))], at(12, 25));
check("site, breakfast put back (a new meal, as the editor adds it): stamped as added after its time, no miss with it",
  hhmm(s) === "am2@08:00,mid@15:00" && isAt(s.mealAdded!.am2, at(12, 25)) && !s.mealMoves!.am2 && isAt(s.mealMoves!.mid.from, at(8)) && keys(s.mealRemoved) === "am,pm");

// The same id again (the editor never does this; a merge of two devices' lists can)
s = await save(ref, (m) => [...m, meal("pm", "20:00", at(12, 30))], at(12, 30));
check("a removed meal back under its own id: stamped as added now", hhmm(s) === "am2@08:00,mid@15:00,pm@20:00" && isAt(s.mealAdded!.pm, at(12, 30)));
s = await save(ref, retime("am2", "08:30", at(12, 35)), at(12, 35));
check("... its removal note goes with the next save of the list", keys(s.mealRemoved) === "am");
check("every stored stamp has the shape the app reads", wellFormed(s) && keys(s.mealMoves) !== "" && keys(s.mealRemoved) !== "");

// A removed meal with no other meal to take its miss, fed or not (review fl61 #1)
const cy = doc(db, "pets/cy/feedingSchedule/schedule");
await save(cy, () => [meal("am", "08:00", at(7)), meal("pm", "20:00", at(7))], at(7));
s = await save(cy, (m) => m.filter((x) => x.id !== "am"), at(12));
check("site, a missed meal removed with nothing to take it: the note keeps the miss", keys(s.mealRemoved) === "am" && isAt(s.mealRemoved!.am.from, at(8)) && !s.mealMoves);
s = await save(cy, (m) => [...m, meal("noon", "13:00", at(12, 5))], at(12, 5));
check("... a meal added afterwards takes it over: the note loses its old time",
  !("from" in s.mealRemoved!.am) && isAt(s.mealMoves!.noon?.from, at(8)) && isAt(s.mealAdded!.noon, at(12, 5)) && wellFormed(s));
const bo = doc(db, "pets/bo/feedingSchedule/schedule");
await save(bo, () => [meal("am", "08:00", at(7)), meal("pm", "20:00", at(7))], at(7));
s = await save(bo, (m) => m.filter((x) => x.id !== "am"), at(12), ["am"]);
check("site, a meal fed today and then removed: no miss in the note", keys(s.mealRemoved) === "am" && !("from" in s.mealRemoved!.am) && s.mealRemoved!.am.time === "08:00");

const stranger = doc(db, "pets/other/feedingSchedule/schedule");
const theirs = feedingChanges({ scheduleItems: [] }, { feedingInfo: { foodName: "Kibble" }, scheduleItems: [meal("x", "08:00", at(12))] }, { scheduleItems: [] }, deleteField, at(12), zone);
await denied("site: the same save on another family's schedule is refused", updateDoc(stranger, theirs.update!));
await denied("... and reading it", getDoc(stranger));

// ---------- The app's shape for O2's mark, and the rules on the three maps ----------
const T = (d: Date) => Timestamp.fromDate(d);
const tryWrite = async (label: string, data: Record<string, unknown>) => {
  try { await updateDoc(bo, data); check(label, true); } catch (e) { check(`${label} (${(e as { code?: string }).code})`, false); }
};
await tryWrite("app shape, a move marked took (MealMove.took), with the meal at its new time", { timesZoneRead: zone,
  scheduleItems: [{ id: "pm", time: T(timeAt("21:00", undefined, at(12, 40), zone)!), portion: "1 cup" }],
  "mealMoves.pm": { at: T(at(12, 40)), time: "21:00", from: T(at(8)), took: true } });
s = await save(bo, retime("pm", "21:30", at(12, 45)), at(12, 45));
check("... the site's next retime of that meal keeps the miss and the mark",
  isAt(s.mealMoves!.pm.at, at(12, 45)) && s.mealMoves!.pm.time === "21:30" && isAt(s.mealMoves!.pm.from, at(8)) && s.mealMoves!.pm.took === true && wellFormed(s));
const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, { at: T(at(12)), time: "08:00" }]));
await denied("mealRemoved a list: refused", updateDoc(bo, { mealRemoved: [{ at: T(at(12)), time: "08:00" }] }));
await denied("mealMoves a string: refused", updateDoc(bo, { mealMoves: "pm" }));
await denied("mealAdded a time: refused", updateDoc(bo, { mealAdded: T(at(12)) }));
await denied("mealRemoved with 1,001 entries: refused", updateDoc(bo, { mealRemoved: many(1001) }));
await tryWrite("mealRemoved with 1,000 entries", { mealRemoved: many(1000) });
s = await save(bo, retime("pm", "22:00", at(12, 50)), at(12, 50));
check("... and the site's save of a schedule that full goes through", hhmm(s) === "pm@22:00");

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
