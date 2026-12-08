// Checks for app/app/care.ts (editing feeding times and medications on petbindr.com/app).
// Run: node scripts/care-test.mts
import { feedingChanges, mealMoves, mealsOnClock, medicationChanges, newMedication, timeAt, timeInput, timeKey, dayKey, ChangedElsewhere, same, type Schedule } from "../app/app/care.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const DEL = { del: true };
const del = () => DEL;
const throwsClash = (label: string, f: () => unknown) => {
  try { f(); check(`${label} (no error)`, false); } catch (e) { check(label, e instanceof ChangedElsewhere); }
};
const ts = (d: Date) => ({ toDate: () => d });

const am = { id: "am", time: ts(new Date(2026, 0, 1, 7, 0)), portion: "1 cup" };
const pm = { id: "pm", time: ts(new Date(2026, 0, 1, 18, 0)), portion: "1 cup", notes: "warm water" };
const base: Schedule = { feedingInfo: { foodName: "Kibble", defaultPortion: "1 cup" }, scheduleItems: [am, pm] };
const copy = <T,>(x: T): T => ({ ...(x as object) } as T);

// Times
check("timeInput reads a stored time", timeInput(am.time) === "07:00");
const moved = timeAt("07:30", am.time)!;
check("timeAt keeps the meal's date", moved.getFullYear() === 2026 && moved.getMonth() === 0 && moved.getDate() === 1 && moved.getHours() === 7 && moved.getMinutes() === 30);
check("timeAt for a new meal is today", timeAt("08:00", undefined, new Date(2026, 10, 20, 15))!.getDate() === 20);
check("timeAt refuses nonsense", timeAt("25:00") === null && timeAt("") === null);
check("same() ignores Timestamp vs Date", same(am.time, new Date(2026, 0, 1, 7, 0)));

// Nothing changed
let out = feedingChanges(base, { ...base, scheduleItems: [copy(am), copy(pm)], mealDays: {} }, base, del);
check("no change writes nothing", !!out.update && Object.keys(out.update).length === 0);

// Edit one meal's portion; someone else added a meal meanwhile
const lunch = { id: "lunch", time: ts(new Date(2026, 0, 1, 12)), portion: "treat" };
out = feedingChanges(base, { ...base, scheduleItems: [{ ...am, portion: "1.5 cups" }, copy(pm)] }, { ...base, scheduleItems: [am, pm, lunch] }, del);
const items = out.update!.scheduleItems as { id: string; portion: string }[];
check("edited meal saved", items.find((m) => m.id === "am")?.portion === "1.5 cups");
check("a meal added elsewhere is kept", items.some((m) => m.id === "lunch"));
check("only the meals are written", Object.keys(out.update!).join() === "scheduleItems");

// Same meal edited in both places
throwsClash("same meal edited in both places stops the save", () =>
  feedingChanges(base, { ...base, scheduleItems: [{ ...am, portion: "2 cups" }, pm] }, { ...base, scheduleItems: [{ ...am, portion: "half" }, pm] }, del));
// Removed here, changed elsewhere
throwsClash("removing a meal someone just changed stops the save", () =>
  feedingChanges(base, { ...base, scheduleItems: [pm] }, { ...base, scheduleItems: [{ ...am, portion: "half" }, pm] }, del));
// Removed here
out = feedingChanges(base, { ...base, scheduleItems: [pm] }, base, del);
check("removing a meal", (out.update!.scheduleItems as { id: string }[]).map((m) => m.id).join() === "pm");
// Added here
const added = { id: "NEW", time: new Date(2026, 10, 20, 12), portion: "snack", notes: "" };
out = feedingChanges(base, { ...base, scheduleItems: [am, pm, added] }, base, del);
const newOne = (out.update!.scheduleItems as Record<string, unknown>[]).find((m) => m.id === "NEW")!;
check("adding a meal", !!newOne && newOne.portion === "snack");
check("a new meal saves no empty notes (like the app)", !("notes" in newOne));

// Food info field by field
out = feedingChanges(base, { ...base, feedingInfo: { foodName: "Salmon", defaultPortion: "1 cup" } }, { ...base, feedingInfo: { foodName: "Kibble", defaultPortion: "2 cups" } }, del);
check("food name written alone", out.update!["feedingInfo.foodName"] === "Salmon" && !("feedingInfo.defaultPortion" in out.update!));
throwsClash("food name changed in both places stops the save", () =>
  feedingChanges(base, { ...base, feedingInfo: { foodName: "Salmon" } }, { ...base, feedingInfo: { foodName: "Beef" } }, del));

// Days
out = feedingChanges(base, { ...base, mealDays: { pm: { weekdays: [1, 3] } } }, base, del);
check("setting a meal's days writes only mealDays.pm", Object.keys(out.update!).join() === "mealDays.pm" && same(out.update!["mealDays.pm"], { weekdays: [1, 3] }));
const withDays: Schedule = { ...base, mealDays: { pm: { weekdays: [1, 3] } } };
out = feedingChanges(withDays, { ...base, mealDays: {} }, withDays, del);
check("back to every day deletes mealDays.pm", out.update!["mealDays.pm"] === DEL);
throwsClash("days changed in both places stops the save", () =>
  feedingChanges(withDays, { ...base, mealDays: { pm: { weekdays: [2] } } }, { ...base, mealDays: { pm: { every: 2, start: "2026-11-20" } } }, del));
out = feedingChanges(withDays, { ...base, mealDays: { pm: { weekdays: [1, 3] } } }, { ...base, mealDays: { pm: { weekdays: [1, 3] }, am: { weekdays: [0] } } }, del);
check("days set elsewhere on another meal are left alone", Object.keys(out.update!).length === 0);

// No schedule yet
out = feedingChanges(null, { feedingInfo: { foodName: "Kibble" }, scheduleItems: [added], mealDays: { NEW: { weekdays: [6] } } }, null, del);
check("first schedule: whole document", !!out.create && (out.create.scheduleItems as unknown[]).length === 1 && same(out.create.mealDays, { NEW: { weekdays: [6] } }));
check("first schedule: food info has the app's required fields", (out.create!.feedingInfo as Record<string, string>).defaultPortion === "");
throwsClash("schedule deleted elsewhere while editing stops the save", () => feedingChanges(base, base!, null, del));

// Medications
const med = { id: "m1", petId: "rex", medicationName: "Apoquel", dosage: "5 mg", frequency: "Daily", scheduledTimes: [ts(new Date(2026, 0, 1, 8))],
  startDate: ts(new Date(2026, 0, 1)), notes: "", isActive: true };
let mc = medicationChanges(med, { ...med, dosage: "5.4 mg" }, med, del);
check("dose change writes only the dose", Object.keys(mc).join() === "dosage" && mc.dosage === "5.4 mg");
mc = medicationChanges(med, { ...med, dosage: "5.4 mg" }, { ...med, notes: "with food" }, del);
check("someone else's note change doesn't block a dose change", Object.keys(mc).join() === "dosage");
throwsClash("dose changed in both places stops the save", () => medicationChanges(med, { ...med, dosage: "6 mg" }, { ...med, dosage: "4 mg" }, del));
throwsClash("medication removed elsewhere stops the save", () => medicationChanges(med, { ...med, dosage: "6 mg" }, null, del));
mc = medicationChanges(med, { ...med, scheduledTimes: [ts(new Date(2026, 0, 1, 8)), new Date(2026, 0, 1, 20)], frequency: "Twice Daily" }, med, del);
check("times and frequency", (mc.scheduledTimes as unknown[]).length === 2 && mc.frequency === "Twice Daily");
mc = medicationChanges({ ...med, endDate: ts(new Date(2026, 11, 1)) }, { ...med, endDate: null }, { ...med, endDate: ts(new Date(2026, 11, 1)) }, del);
check("clearing the end date deletes it", mc.endDate === DEL);
mc = medicationChanges(med, { ...med, isActive: false }, med, del);
check("Stop Giving It sets isActive false", mc.isActive === false);
const stopAt = new Date(2026, 11, 8, 12);
mc = medicationChanges(med, { ...med, isActive: false }, med, del, stopAt);
check("Stop Giving It saves when (pausedAt), as the app does", mc.isActive === false && mc.pausedAt === stopAt && Object.keys(mc).sort().join() === "isActive,pausedAt");
const stopped = { ...med, isActive: false };
mc = medicationChanges(stopped, { ...stopped, isActive: true }, stopped, del, stopAt);
check("turning it back on clears pausedAt", mc.isActive === true && mc.pausedAt === DEL);
// When each time was put on it (`timesAdded`, review fl58 #15), as the app's LateRule:
// { at, from? }, `from` the old time of a moved dose on the day of the move (review fl59 #20)
type TS = { at?: Date; from?: Date };
const stampIs = (map: unknown, key: string, at: Date, from?: Date) => {
  const v = (map as Record<string, TS>)?.[key];
  return !!v && v.at === at && (from ? v.from?.getTime() === from.getTime() : !("from" in v));
};
check("turning it back on stamps every time (timesAdded)", stampIs(mc.timesAdded, "0800", stopAt) && Object.keys(mc).sort().join() === "isActive,pausedAt,timesAdded");
const t8 = med.scheduledTimes[0], t14 = new Date(2026, 0, 1, 14), t20 = new Date(2026, 0, 1, 20), t9 = new Date(2026, 0, 1, 9);
check("time key is the clock time", timeKey(t8) === "0800" && timeKey(t14) === "1400" && timeKey(undefined) === "");
mc = medicationChanges(med, { ...med, scheduledTimes: [t8, t14] }, med, del, stopAt);
check("a time added: only it is stamped, with no old time", Object.keys(mc.timesAdded as object).join() === "1400" && stampIs(mc.timesAdded, "1400", stopAt));
const two = { ...med, scheduledTimes: [t8, t20], timesAdded: { "0800": ts(new Date(2026, 0, 2)), "2000": ts(new Date(2026, 0, 3)) } };
mc = medicationChanges(two, { ...two, scheduledTimes: [t9, t20] }, two, del, stopAt);
check("a dose moved: the new time stamped, the old stamp dropped, the other kept",
  Object.keys(mc.timesAdded as object).sort().join() === "0900,2000" && stampIs(mc.timesAdded, "0900", stopAt, new Date(2026, 11, 8, 8)) && (mc.timesAdded as Record<string, unknown>)["2000"] === two.timesAdded["2000"]);
{
  // 8:00 not given, moved at 10:00 to 2:00 PM and back: the first old time stands
  const at10 = new Date(2026, 11, 8, 10), at1005 = new Date(2026, 11, 8, 10, 5), d8 = new Date(2026, 11, 8, 8);
  const away = medicationChanges(med, { ...med, scheduledTimes: [t14] }, med, del, at10).timesAdded as Record<string, TS>;
  check("moved after missed keeps the old time", stampIs(away, "1400", at10, d8));
  const there = { ...med, scheduledTimes: [t14], timesAdded: away };
  const back = medicationChanges(there, { ...there, scheduledTimes: [t8] }, there, del, at1005).timesAdded;
  check("... moved back the same day: still from the missed 8:00", stampIs(back, "0800", at1005, d8));
  const next = new Date(2026, 11, 9, 15);
  check("... the next day a move starts over", stampIs(medicationChanges(there, { ...there, scheduledTimes: [t9] }, there, del, next).timesAdded, "0900", next, new Date(2026, 11, 9, 14)));
  const addedLate = { ...med, timesAdded: { "0800": { at: at10 } } };
  check("a time added after its time, then moved: reads as added", stampIs(medicationChanges(addedLate, { ...addedLate, scheduledTimes: [t9] }, addedLate, del, at1005).timesAdded, "0900", at1005));
  const bare = { ...med, timesAdded: { "0800": ts(at10) } };
  check("a bare stamp (list 59's shape) says nothing: the move keeps the time it had", stampIs(medicationChanges(bare, { ...bare, scheduledTimes: [t9] }, bare, del, at1005).timesAdded, "0900", at1005, d8));
  const twoMoved = medicationChanges(two, { ...two, scheduledTimes: [t9, new Date(2026, 0, 1, 21)] }, two, del, at10).timesAdded;
  check("two doses moved: paired in clock order", stampIs(twoMoved, "0900", at10, d8) && stampIs(twoMoved, "2100", at10, new Date(2026, 11, 8, 20)));
  const oneMore = medicationChanges(med, { ...med, scheduledTimes: [t9, t20] }, med, del, at10).timesAdded;
  check("one removed, two put on: one is the move, the other added", stampIs(oneMore, "0900", at10, d8) && stampIs(oneMore, "2000", at10));
}
mc = medicationChanges(two, { ...two, scheduledTimes: [t8] }, two, del, stopAt);
check("a time removed only: no stamp written", !!mc.scheduledTimes && !("timesAdded" in mc));
mc = medicationChanges(med, { ...med, dosage: "6 mg" }, med, del, stopAt);
check("an edit that leaves the times alone writes no stamp", !("timesAdded" in mc));
mc = medicationChanges(med, { ...med, isActive: false }, med, del, stopAt);
check("Stop Giving It writes no time stamp", !("timesAdded" in mc));
mc = medicationChanges(med, { ...med, dosage: "5.4 mg" }, med, del);
check("another edit leaves pausedAt alone", !("pausedAt" in mc));
mc = medicationChanges(stopped, { ...stopped, isActive: false, notes: "x" }, stopped, del);
check("an edit of one already stopped doesn't move its pausedAt", !("pausedAt" in mc) && !("isActive" in mc));
check("a new medication says when it was added (createdAt)", newMedication("rex", { medicationName: "G", scheduledTimes: [] }, "ID2", stopAt).createdAt === stopAt);
mc = medicationChanges(med, { ...med, frequency: "Hourly" }, med, del);
check("an unknown frequency is saved as Daily (the app couldn't read it)", mc.frequency === "Daily");
const nm = newMedication("rex", { medicationName: " Gabapentin ", dosage: "100 mg", frequency: "Twice Daily", scheduledTimes: [new Date()], startDate: new Date(), notes: "" }, "ID1");
check("new medication has every field the app needs", ["id", "petId", "medicationName", "dosage", "frequency", "scheduledTimes", "startDate", "notes", "isActive"].every((k) => k in nm) && !("endDate" in nm));
check("new medication trims its name", nm.medicationName === "Gabapentin" && nm.isActive === true);

// On the pet's home clock (hand-check 19 finding 3): an LA pet's 7 AM meal is
// 07:00 in its editor and saved as 7 AM LA, wherever the browser is
{
  const LA = "America/Los_Angeles";
  const sevenLA = new Date("2026-12-01T15:00:00Z");
  check("home clock: 7 AM LA shows 07:00", timeInput(sevenLA, LA) === "07:00");
  check("home clock: in Tokyo it would read 00:00 the next day", timeInput(sevenLA, "Asia/Tokyo") === "00:00");
  check("home clock: 18:30 typed saves 6:30 PM LA on the kept day",
    timeAt("18:30", sevenLA, undefined, LA)?.toISOString() === "2026-12-02T02:30:00.000Z");
  check("home clock: a new time is today at home (Dec 1 in LA, Dec 2 in Tokyo at that moment)",
    timeAt("08:00", undefined, new Date("2026-12-02T04:00:00Z"), LA)?.toISOString() === "2026-12-01T16:00:00.000Z");
  check("home clock: summer time (PDT)", timeAt("07:00", new Date("2026-07-01T19:00:00Z"), undefined, LA)?.toISOString() === "2026-07-01T14:00:00.000Z");
  check("home day key", dayKey(new Date("2026-12-02T04:00:00Z"), LA) === "2026-12-01");
  check("a bad zone: the browser's", timeInput(sevenLA, "Nowhere/Here") === timeInput(sevenLA));
}

// When a meal moved (review fl34 #2): saved with an edit of its time
const NOW = new Date(2026, 11, 3, 9);
const movedAm = { ...am, time: new Date(2026, 0, 1, 8, 0) };
const mv = mealMoves(base, [movedAm, copy(pm)], base, undefined, NOW);
check("moved breakfast: a move to 08:00", Object.keys(mv).join() === "mealMoves.am" && mv["mealMoves.am"].time === "08:00" && mv["mealMoves.am"].at === NOW);
{
  const fromAm = timeAt(timeInput(am.time), undefined, NOW)!;
  check("... with the old time today (from)", mv["mealMoves.am"].from.getTime() === fromAm.getTime());
  const thereNow = { ...base, scheduleItems: [movedAm, pm], mealMoves: { am: mv["mealMoves.am"] } };
  const later = new Date(NOW.getTime() + 300_000);
  const backMv = mealMoves(thereNow, [copy(am), copy(pm)], thereNow, undefined, later)["mealMoves.am"];
  const missedFirst = fromAm < NOW;
  check("moved back the same day: the first old time stands when it had been missed", backMv.from.getTime() === (missedFirst ? fromAm.getTime() : timeAt("08:00", undefined, later)!.getTime()));
  const old59 = { ...thereNow, mealMoves: { am: { at: NOW, time: "08:00" } } };
  check("back from a move saved without from: from the time it had", mealMoves(old59, [copy(am), copy(pm)], old59, undefined, later)["mealMoves.am"].from.getTime() === timeAt("08:00", undefined, later)!.getTime());
}
check("nothing moved: no move", Object.keys(mealMoves(base, [copy(am), copy(pm)], base, undefined, NOW)).length === 0);
check("a new meal isn't a move", Object.keys(mealMoves(base, [{ id: "new", time: new Date(2026, 0, 1, 12) }], base, undefined, NOW)).length === 0);
check("already moved there elsewhere: no move", Object.keys(mealMoves(base, [movedAm], { ...base, scheduleItems: [movedAm, pm] }, undefined, NOW)).length === 0);

// Review fl35 #2: during a home-zone move (pet now in New York, the stored list
// still on LA's clock) a typed 08:00 is put on the list's clock (listZone) and
// readers read it there (timesZoneRead); the move must say 08:00 on that clock
{
  const LA = "America/Los_Angeles", NY = "America/New_York";
  const sevenLA = new Date("2026-12-01T15:00:00Z");
  const list = { scheduleItems: [{ id: "am", time: sevenLA }], timesZone: LA } as Schedule;
  const typed = timeAt("08:00", sevenLA, undefined, LA)!;   // CareEditor: on listZone's clock
  const onList = mealMoves(list, [{ id: "am", time: typed }], list, LA, NOW);
  check("zone move pending: the move is 08:00 on the list's clock", onList["mealMoves.am"]?.time === "08:00");
  check("zone move pending: on the pet's new clock it would say 11:00 (the bug)",
    mealMoves(list, [{ id: "am", time: typed }], list, NY, NOW)["mealMoves.am"]?.time === "11:00");
}

// fl36 follow-up to #7: a meal carrying its own zone mark (an app offline
// additions save not settled yet) is put on the list's clock before a save,
// which drops the mark: picked 08:30 in Denver stays 08:30 on the LA list
{
  const DEN = "America/Denver", LAZ = "America/Los_Angeles";
  const picked = new Date("2026-12-01T15:30:00Z"); // 08:30 Denver
  const plain = new Date("2026-12-01T15:30:00Z");  // 07:30 LA
  const sched = { scheduleItems: [{ id: "am", time: picked, portion: "1", timesZoneRead: DEN }, { id: "pm", time: plain, portion: "1" }], timesZone: LAZ } as Schedule;
  const on = mealsOnClock(sched, LAZ)!;
  check("mealsOnClock: marked meal moved to 08:30 LA, mark gone", timeInput(on.scheduleItems![0].time, LAZ) === "08:30" && !("timesZoneRead" in on.scheduleItems![0]));
  check("mealsOnClock: unmarked meal on the list's clock as it was", on.scheduleItems![1].time === plain);
  check("mealsOnClock: a list with an unsettled timesZoneRead moves to the stored zone",
    timeInput(mealsOnClock({ scheduleItems: [{ id: "x", time: plain }], timesZone: DEN, timesZoneRead: LAZ } as Schedule, DEN)!.scheduleItems![0].time, DEN) === "07:30");
  const cur = mealsOnClock(sched, LAZ);
  const out = feedingChanges(mealsOnClock(sched, LAZ), { feedingInfo: {}, scheduleItems: [...on.scheduleItems!.map((m) => ({ ...m })), { id: "new", time: plain, portion: "2" }] }, cur, () => null);
  const amOut = (out.update?.scheduleItems as { id: string; time: Date }[] | undefined)?.find((m) => m.id === "am");
  check("save adding a meal: the kept marked meal is written at 08:30 LA", !!amOut && timeInput(amOut.time, LAZ) === "08:30");
}

// A meal added here is stamped in `mealAdded` (the app reads it: not Overdue on the day it was added late)
{
  const when = new Date(2026, 11, 8, 22, 0);
  const snack = { id: "snack", time: ts(new Date(2026, 0, 1, 8)), portion: "treat" };
  const added = feedingChanges(base, { ...base, scheduleItems: [copy(am), copy(pm), snack] }, base, del, when);
  check("a meal added here gets its added time", added.update!["mealAdded.snack"] === when && !("mealAdded.am" in added.update!));
  const edited = feedingChanges(base, { ...base, scheduleItems: [{ ...am, portion: "3 cups" }, copy(pm)] }, base, del, when);
  check("an edited meal gets no added time", !Object.keys(edited.update!).some((k) => k.startsWith("mealAdded")));
  const first = feedingChanges(null, { scheduleItems: [snack] }, null, del, when);
  check("a first schedule stamps every meal", same((first.create!.mealAdded as Record<string, Date>).snack, when));
}

// Fresh list 60 O2 (review fl59 #18): old stamps of meals no longer on the list are pruned
{
  const nowP = new Date(2026, 11, 20, 12), old = new Date(2026, 11, 1), fresh = new Date(2026, 11, 19);
  const cur: Schedule = { ...base, scheduleItems: [am, pm],
    mealMoves: { am: { at: ts(old), time: "07:00" }, gone: { at: ts(old), time: "09:00" }, recent: { at: fresh, time: "09:00" }, "a.b": { at: old, time: "09:00" }, bad: "x" as never },
    mealAdded: { am: ts(old), pm: ts(old), gone: old, recent: ts(fresh), ahead: new Date(2026, 11, 25), bad: "x" as never } };
  let p = feedingChanges(cur, { ...cur, scheduleItems: [copy(am)] }, cur, del, nowP).update!;
  check("prune: a removed meal's old stamps go with a save of the list", p["mealMoves.gone"] === DEL && p["mealAdded.gone"] === DEL);
  check("prune: listed meals, the meal removed in this save, recent, future, unreadable and odd-id stamps stay",
    Object.keys(p).sort().join() === "mealAdded.gone,mealMoves.gone,scheduleItems");
  p = feedingChanges(cur, { ...cur, feedingInfo: { ...cur!.feedingInfo, foodName: "Other" } }, cur, del, nowP).update!;
  check("prune: not on a save that leaves the list alone", !Object.keys(p).some((k) => k.startsWith("meal")));
  p = feedingChanges(cur, { ...cur, scheduleItems: [copy(am), copy(pm), { id: "gone", time: new Date(2026, 0, 1, 9), portion: "" }] }, cur, del, nowP).update!;
  check("prune: a meal put back in this save keeps its move and is stamped as added now", !("mealMoves.gone" in p) && p["mealAdded.gone"] === nowP);
}

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
