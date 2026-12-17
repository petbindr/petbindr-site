// Checks for app/app/care.ts (editing feeding times and medications on petbindr.com/app).
// Run: node scripts/care-test.mts
import { frequencyOf, frequencyLabel, frequencyForTimes, feedingChanges, mealMoves, mealRemovals, mealsOnClock, medicationChanges, resumeStamped, newMedication, stampKeyWrites, timesTaken, timeAt, timeInput, timeKey, dayKey, ChangedElsewhere, same, type Schedule } from "../app/app/care.ts";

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
// List 83 D12 (review fl59 #6): resume records the pause and stamps only the times whose last
// dose fell inside it; a dose before the pause keeps its state
{
  const resumeAt = new Date(2026, 11, 8, 12);
  const inPause = { ...med, isActive: false, pausedAt: ts(new Date(2026, 11, 8, 7)) };
  let r = medicationChanges(inPause, { ...inPause, isActive: true }, inPause, del, resumeAt);
  const p = r.pauses as { from: Date; to: Date }[];
  check("D12 resume: the pause is recorded { from: pausedAt, to: now }",
    Array.isArray(p) && p.length === 1 && p[0].from.getTime() === new Date(2026, 11, 8, 7).getTime() && p[0].to === resumeAt);
  check("D12 resume: 8:00 fell inside the pause (7:00-12:00): stamped", stampIs(r.timesAdded, "0800", resumeAt));
  const afterDose = { ...med, isActive: false, pausedAt: ts(new Date(2026, 11, 8, 9)), pauses: [{ from: new Date(2026, 11, 1), to: new Date(2026, 11, 2) }] };
  r = medicationChanges(afterDose, { ...afterDose, isActive: true }, afterDose, del, resumeAt);
  check("D12 resume: 8:00 was before the pause (9:00): not stamped, still missed", !stampIs(r.timesAdded, "0800", resumeAt));
  check("D12 resume: an earlier pause is kept (no arrayUnion: the list whole)", (r.pauses as unknown[]).length === 2);
  const overnight = { ...med, scheduledTimes: [new Date(2026, 0, 1, 20)], isActive: false, pausedAt: ts(new Date(2026, 11, 7, 19)) };
  r = medicationChanges(overnight, { ...overnight, isActive: true }, overnight, del, resumeAt);
  check("D12 resume: yesterday's 8 PM inside a pause from 7 PM: stamped", stampIs(r.timesAdded, "2000", resumeAt));
  const union = (e: unknown) => ({ union: e });
  r = medicationChanges(inPause, { ...inPause, isActive: true }, inPause, del, resumeAt, undefined, union as never);
  check("D12 resume: appended with arrayUnion when given", (r.pauses as { union: { to: Date } }).union.to === resumeAt);
  r = medicationChanges(inPause, { ...inPause, dosage: "6 mg" }, inPause, del, resumeAt);
  check("D12 an edit of a paused one records no pause", !("pauses" in r));
  const behind = new Date(2026, 11, 8, 6, 58);
  r = medicationChanges(inPause, { ...inPause, isActive: true }, inPause, del, behind);
  const q = r.pauses as { from: Date; to: Date }[];
  check("fl85 c-7 resume on a clock behind the pause: ends where it began, never before",
    q.length === 1 && q[0].from.getTime() === new Date(2026, 11, 8, 7).getTime() && q[0].to.getTime() === q[0].from.getTime());
}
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
  {
    // review fl61 #5 (list 62 O1): 10:00 PM added at 11:00 PM on the 7th, nudged to 10:30 PM on the 8th at 7:00 AM
    const t22 = new Date(2026, 0, 1, 22), t2230 = new Date(2026, 0, 1, 22, 30), t6 = new Date(2026, 0, 1, 6), at7 = new Date(2026, 11, 8, 7), d22 = new Date(2026, 11, 8, 22);
    const night = (at: Date, from?: Date) => ({ ...med, scheduledTimes: [t22], timesAdded: { "2200": from ? { at, from } : { at } } });
    const nudge = (m: ReturnType<typeof night>, to: Date, now = at7) => medicationChanges(m, { ...m, scheduledTimes: [to] }, m, del, now).timesAdded;
    const lateAdd = night(new Date(2026, 11, 7, 23));
    check("a time put on last night after its time, nudged while still ahead: saved with no old time", stampIs(nudge(lateAdd, t2230), "2230", at7));
    check("... put on last night before its time: keeps the old time", stampIs(nudge(night(new Date(2026, 11, 7, 21)), t2230), "2230", at7, d22));
    check("... moved last night after it was missed: keeps the old time", stampIs(nudge(night(new Date(2026, 11, 7, 23), new Date(2026, 11, 7, 20)), t2230), "2230", at7, d22));
    check("... moved to a time already past: keeps the old time", stampIs(nudge(lateAdd, t6), "0600", at7, d22));
    check("... put on two days ago: keeps the old time", stampIs(nudge(night(new Date(2026, 11, 6, 23)), t2230), "2230", at7, d22));
    const at23 = new Date(2026, 11, 8, 23);
    check("... moved once the old time has passed today: missed today, as before", stampIs(nudge(lateAdd, new Date(2026, 0, 1, 23, 30), at23), "2330", at23, d22));
  }
  const bare = { ...med, timesAdded: { "0800": ts(at10) } };
  check("a bare stamp (list 59's shape) says nothing: the move keeps the time it had", stampIs(medicationChanges(bare, { ...bare, scheduledTimes: [t9] }, bare, del, at1005).timesAdded, "0900", at1005, d8));
  const twoMoved = medicationChanges(two, { ...two, scheduledTimes: [t9, new Date(2026, 0, 1, 21)] }, two, del, at10).timesAdded;
  check("two doses moved: paired in clock order", stampIs(twoMoved, "0900", at10, d8) && stampIs(twoMoved, "2100", at10, new Date(2026, 11, 8, 20)));
  const oneMore = medicationChanges(med, { ...med, scheduledTimes: [t9, t20] }, med, del, at10).timesAdded;
  check("one removed, two put on: one is the move, the other added", stampIs(oneMore, "0900", at10, d8) && stampIs(oneMore, "2000", at10));
}
mc = medicationChanges(two, { ...two, scheduledTimes: [t8] }, two, del, stopAt);
check("a time removed only: its stamp is dropped (fl60 #16) and the removal noted", !!mc.scheduledTimes && Object.keys(mc.timesAdded as object).join() === "0800" && !!(mc.timesRemoved as Record<string, unknown>)?.["2000"]);
mc = medicationChanges(med, { ...med, dosage: "6 mg" }, med, del, stopAt);
check("an edit that leaves the times alone writes no stamp", !("timesAdded" in mc));
mc = medicationChanges(med, { ...med, isActive: false }, med, del, stopAt);
check("Stop Giving It writes no time stamp", !("timesAdded" in mc));
// Fresh list 66 #5 (review fl65 ii-2): a stamp left on a time that isn't listed (an offline phone's save from a
// stale copy) goes with the next save, also one that leaves the times alone; the removal notes stay
{
  const strayMed = { ...med, scheduledTimes: [t8], timesAdded: { "0800": { at: stopAt }, "2000": { at: stopAt } },
    timesRemoved: { "2000": { at: stopAt, fromKey: "1900" } } };
  mc = medicationChanges(strayMed, { ...strayMed, dosage: "6 mg" }, strayMed, del, stopAt);
  check("fl66 #5 a save drops a stamp whose time isn't listed, the removal note stays",
    same(mc.timesAdded, { "0800": { at: stopAt } }) && !("timesRemoved" in mc) && mc.dosage === "6 mg");
  mc = medicationChanges(strayMed, { ...strayMed, scheduledTimes: [t8, t14] }, strayMed, del, stopAt);
  check("fl66 #5 ... and a save that changes the times", Object.keys(mc.timesAdded as object).sort().join() === "0800,1400"
    && (mc.timesRemoved === undefined || (mc.timesRemoved as Record<string, unknown>)["2000"] !== undefined));
}
// Review fl66 i-4 (list 67 S1): a medication with stamps and no times list (the app can't read one, so none should
// exist). Pinned as it is: a save of another field drops every stamp, and leaves the removal notes
{
  const noList = { ...med, scheduledTimes: undefined, timesAdded: { "0800": { at: stopAt }, "2000": { at: stopAt } },
    timesRemoved: { "1900": { at: stopAt } } };
  mc = medicationChanges(noList, { ...noList, dosage: "6 mg" }, noList, del, stopAt);
  check("fl66 i-4 no times list: a save drops every stamp, the removal notes stay",
    same(mc.timesAdded, {}) && !("timesRemoved" in mc) && !("scheduledTimes" in mc) && mc.dosage === "6 mg");
}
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
{
  // Review fl60 #14: a stored time that can't be read gives a move without `from`
  // (it was "moved from now", which the app read as moved in advance: never late that day)
  const unread = { ...base, scheduleItems: [{ ...am, time: "soon" as unknown as Date }, pm] } as Schedule;
  const got = mealMoves(base, [movedAm, copy(pm)], unread, undefined, NOW)["mealMoves.am"];
  check("a stored time that can't be read: the move is saved without from", !!got && got.at === NOW && !("from" in got));
}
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
    Object.keys(p).sort().join() === "mealAdded.gone,mealMoves.gone,mealRemoved.pm,scheduleItems");
  p = feedingChanges(cur, { ...cur, feedingInfo: { ...cur!.feedingInfo, foodName: "Other" } }, cur, del, nowP).update!;
  check("prune: not on a save that leaves the list alone", !Object.keys(p).some((k) => k.startsWith("meal")));
  p = feedingChanges(cur, { ...cur, scheduleItems: [copy(am), copy(pm), { id: "gone", time: new Date(2026, 0, 1, 9), portion: "" }] }, cur, del, nowP).update!;
  check("prune: a meal put back in this save keeps its move and is stamped as added now", !("mealMoves.gone" in p) && p["mealAdded.gone"] === nowP);
}

// Fresh list 61 O1 (review fl60 #11, #16, #17a): a record of removals
{
  const D = (h: number, m = 0) => new Date(2026, 11, 8, h, m);
  const t = (h: number, m = 0) => new Date(2026, 0, 1, h, m);
  const med1 = { id: "m", petId: "p", medicationName: "Apoquel", dosage: "", frequency: "Daily", scheduledTimes: [t(8)], startDate: t(0), notes: "", isActive: true };
  type Map = Record<string, { at?: Date; from?: Date }>;
  // Checks written before list 63 compare the stamps without the old key (`fromKey`); the fl63 checks read it
  const bareKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(bareKeys) : v && typeof v === "object" && !(v instanceof Date)
    ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "fromKey").map(([k, x]) => [k, bareKeys(x)])) : v;
  const eq = (a: unknown, b: unknown) => same(JSON.stringify(b).includes("fromKey") ? a : bareKeys(a), b);
  // (b) remove 8:00 at 10:00, save, add 8:00 back at 10:05
  const both = { ...med1, scheduledTimes: [t(8), t(20)] };
  let c1 = medicationChanges(both, { ...both, scheduledTimes: [t(20)] }, both, del, D(10));
  check("dose: a missed time removed is noted with the moment it was owed", eq(c1.timesRemoved, { "0800": { at: D(10), from: D(8) } }) && !("timesAdded" in c1));
  const after = { ...both, scheduledTimes: [t(20)], timesRemoved: c1.timesRemoved as Map };
  let c2 = medicationChanges(after, { ...after, scheduledTimes: [t(8), t(20)] }, after, del, D(10, 5));
  check("dose: put back the same day, it keeps the miss (from) and the note goes", eq(c2.timesAdded, { "0800": { at: D(10, 5), from: D(8) } }) && eq(c2.timesRemoved, {}));
  c2 = medicationChanges(after, { ...after, scheduledTimes: [t(9), t(20)] }, after, del, D(10, 5));
  check("dose: another time added after the removal takes the miss over, once",
    eq(c2.timesAdded, { "0900": { at: D(10, 5), from: D(8) } }) && eq(c2.timesRemoved, { "0800": { at: D(10) } }));
  c2 = medicationChanges(after, { ...after, scheduledTimes: [t(8), t(20)] }, after, del, new Date(2026, 11, 9, 7));
  check("dose: put back the next day, it is a time added", eq(c2.timesAdded, { "0800": { at: new Date(2026, 11, 9, 7) } }));
  // (a) add 9:00 at 10:00, save, remove 8:00
  const withNine = { ...med1, scheduledTimes: [t(8), t(9)], timesAdded: { "0900": { at: D(10) } } };
  c1 = medicationChanges(withNine, { ...withNine, scheduledTimes: [t(9)] }, withNine, del, D(10, 1));
  check("dose: a time added after the miss, then the missed time removed: the added one carries it",
    eq(c1.timesAdded, { "0900": { at: D(10), from: D(8) } }) && eq(c1.timesRemoved, { "0800": { at: D(10, 1) } }));
  const early = { ...med1, scheduledTimes: [t(8), t(9)], timesAdded: { "0900": { at: D(7) } } };
  c1 = medicationChanges(early, { ...early, scheduledTimes: [t(9)] }, early, del, D(10));
  check("dose: a time added before the miss doesn't take it", !("timesAdded" in c1) && eq(c1.timesRemoved, { "0800": { at: D(10), from: D(8) } }));
  c1 = medicationChanges(both, { ...both, scheduledTimes: [t(8)] }, both, del, D(10));
  check("dose: a time removed before it is due owes nothing", eq(c1.timesRemoved, { "2000": { at: D(10) } }));
  const lateAdd = { ...both, timesAdded: { "0800": { at: D(9) }, "2000": { at: new Date(2026, 11, 1) } } };
  c1 = medicationChanges(lateAdd, { ...lateAdd, scheduledTimes: [t(20)] }, lateAdd, del, D(10));
  check("dose: a time added after its time, removed: owes nothing; its stamp goes (fl60 #16)",
    eq(c1.timesRemoved, { "0800": { at: D(10) } }) && eq(c1.timesAdded, { "2000": { at: new Date(2026, 11, 1) } }));
  const oldNotes = { ...both, timesRemoved: Object.fromEntries([["0700", { at: new Date(2026, 11, 1) }], ...Array.from({ length: 120 }, (_, i) => [`1${String(100 + i)}`, { at: new Date(D(9).getTime() - i * 1000) }])]) as Map };
  c1 = medicationChanges(oldNotes, { ...oldNotes, scheduledTimes: [t(8)] }, oldNotes, del, D(10));
  const kept = Object.keys(c1.timesRemoved as object);
  check("dose: notes older than two days go, and only the 100 newest stay", kept.length === 100 && kept.includes("2000") && !kept.includes("0700"));
  c1 = medicationChanges(both, { ...both, scheduledTimes: [t(9), t(20)] }, both, del, D(10));
  check("dose: a move in one save still pairs, the old time noted without a miss", eq(c1.timesAdded, { "0900": { at: D(10), from: D(8) } }) && eq(c1.timesRemoved, { "0800": { at: D(10) } }));

  // Fresh list 63 O1 (review fl62 #i-3's rest): a move stores its old key; a removal keeps the key its time was moved from
  const sevenTen = { ...med1, scheduledTimes: [t(7), t(10)] };
  c1 = medicationChanges(sevenTen, { ...sevenTen, scheduledTimes: [t(8), t(10, 30)] }, sevenTen, del, D(7, 30));
  check("fl63 #5 a move stores the old key on its stamp", eq(c1.timesAdded, { "0800": { at: D(7, 30), from: D(7), fromKey: "0700" }, "1030": { at: D(7, 30), from: D(10), fromKey: "1000" } }));
  const moved = { ...sevenTen, scheduledTimes: [t(8), t(10, 30)], timesAdded: c1.timesAdded as Map, timesRemoved: c1.timesRemoved as Map };
  c2 = medicationChanges(moved, { ...moved, scheduledTimes: [t(10, 30)] }, moved, del, D(7, 45));
  check("fl63 #5 ... removing 8:00 keeps the key it was moved from", eq((c2.timesRemoved as Record<string, unknown>)["0800"], { at: D(7, 45), from: D(7), fromKey: "0700" }));
  // Review fl63 i-5: a malformed stored old key ("2599") is not carried to the removal note
  const badK = { ...sevenTen, scheduledTimes: [t(8), t(10)], timesAdded: { "0800": { at: D(7, 30), from: D(7), fromKey: "2599" } } as Map };
  c2 = medicationChanges(badK, { ...badK, scheduledTimes: [t(10)] }, badK, del, D(7, 45));
  check("fl64 i-5 a stored fromKey 2599 is dropped, not carried to the removal note", !JSON.stringify(c2.timesRemoved ?? {}).includes("2599"));
  const added9 = { ...med1, scheduledTimes: [t(8), t(9)], timesAdded: { "0900": { at: D(10) } } };
  c1 = medicationChanges(added9, { ...added9, scheduledTimes: [t(9)] }, added9, del, D(10, 1));
  check("fl63 #5 a time added after the miss that takes it over names the removed key", eq(c1.timesAdded, { "0900": { at: D(10), from: D(8), fromKey: "0800" } }));
  // Review fl63 i-3: 9:00 put on yesterday after its time, moved ahead at 7:30 to 10:00 (no old time), 7:00 missed and
  // removed at 9:30: 10:00 takes the miss over and keeps its own old key; taken off at 9:45, its note keeps 9:00
  const nudged = { ...med1, scheduledTimes: [t(7), t(8, 30), t(9)], timesAdded: { "0900": { at: new Date(2026, 11, 7, 10) } } as Map };
  c1 = medicationChanges(nudged, { ...nudged, scheduledTimes: [t(7), t(8, 30), t(10)] }, nudged, del, D(7, 30));
  const nudged2 = { ...nudged, scheduledTimes: [t(7), t(8, 30), t(10)], timesAdded: c1.timesAdded as Map, timesRemoved: c1.timesRemoved as Map };
  c2 = medicationChanges(nudged2, { ...nudged2, scheduledTimes: [t(8, 30), t(10)] }, nudged2, del, D(9, 30));
  check("fl63 i-3 the heir takes the 7:00 miss and keeps its own old key",
    eq((c2.timesAdded as Record<string, unknown>)["1000"], { at: D(7, 30), from: D(7), fromKey: "0900" }));
  const nudged3 = { ...nudged2, scheduledTimes: [t(8, 30), t(10)], timesAdded: c2.timesAdded as Map, timesRemoved: c2.timesRemoved as Map };
  const c3 = medicationChanges(nudged3, { ...nudged3, scheduledTimes: [t(8, 30)] }, nudged3, del, D(9, 45));
  check("fl63 i-3 ... taken off, its note keeps 9:00", (c3.timesRemoved as Record<string, { fromKey?: string }>)["1000"]?.fromKey === "0900");
  // Review fl63 i-4: 7:00 moved at 7:30 to 8:00, at 7:45 on to 9:00, 8:00 put back at 7:50: its note keeps the chain
  const p0 = { ...med1, scheduledTimes: [t(7), t(20)] };
  c1 = medicationChanges(p0, { ...p0, scheduledTimes: [t(8), t(20)] }, p0, del, D(7, 30));
  const p1 = { ...p0, scheduledTimes: [t(8), t(20)], timesAdded: c1.timesAdded as Map, timesRemoved: c1.timesRemoved as Map };
  c2 = medicationChanges(p1, { ...p1, scheduledTimes: [t(9), t(20)] }, p1, del, D(7, 45));
  const p2 = { ...p1, scheduledTimes: [t(9), t(20)], timesAdded: c2.timesAdded as Map, timesRemoved: c2.timesRemoved as Map };
  const c4 = medicationChanges(p2, { ...p2, scheduledTimes: [t(8), t(9), t(20)] }, p2, del, D(7, 50));
  check("fl63 i-4 putting 8:00 back keeps what the chain needs of its note",
    eq(((c4.timesRemoved ?? p2.timesRemoved) as Record<string, unknown>)["0800"], { at: D(7, 45), fromKey: "0700" }));
  const sole = { ...med1, scheduledTimes: [t(20)], timesRemoved: { "0800": { at: D(7, 30) } } as Map };
  c1 = medicationChanges(sole, { ...sole, scheduledTimes: [t(8), t(20)] }, sole, del, D(7, 40));
  check("fl63 i-4 a note with no old key still goes when its time is back", eq(c1.timesRemoved, {}));

  // Meals
  const bf = { id: "bf", time: ts(t(8)), portion: "1" }, dn = { id: "dn", time: ts(t(18)), portion: "1" };
  const sched: Schedule = { feedingInfo: { foodName: "K", defaultPortion: "" }, scheduleItems: [bf, dn], mealAdded: { bf: new Date(2026, 10, 1), dn: new Date(2026, 10, 1) } };
  let u = feedingChanges(sched, { ...sched, scheduleItems: [copy(dn)] }, sched, del, D(10)).update!;
  check("meal: a missed meal removed is noted with its time and the moment it was owed", eq(u["mealRemoved.bf"], { at: D(10), time: "08:00", from: D(8) }));
  const gone: Schedule = { ...sched, scheduleItems: [dn], mealRemoved: { bf: u["mealRemoved.bf"] as never } };
  const neu = { id: "neu", time: t(8), portion: "1" };
  u = feedingChanges(gone, { ...gone, scheduleItems: [copy(dn), neu] }, gone, del, D(10, 5)).update!;
  check("meal: a meal added later that day takes the miss over (a move dated as its adding), once",
    eq(u["mealMoves.neu"], { at: D(10, 5), time: "08:00", from: D(8) }) && same(u["mealAdded.neu"], D(10, 5)));
  check("... and the note loses its miss", eq(u["mealRemoved.bf"], { at: D(10), time: "08:00" }));
  u = feedingChanges(sched, { ...sched, scheduleItems: [copy(dn), neu] }, sched, del, D(10)).update!;
  check("meal: removed and another added in one save: the same", eq(u["mealMoves.neu"], { at: D(10), time: "08:00", from: D(8) }) && eq(u["mealRemoved.bf"], { at: D(10), time: "08:00" }));
  const nine = { id: "nine", time: ts(t(9)), portion: "1" };
  const withMeal: Schedule = { ...sched, scheduleItems: [bf, dn, nine], mealAdded: { ...sched!.mealAdded, nine: D(10) } };
  u = feedingChanges(withMeal, { ...withMeal, scheduleItems: [copy(dn), copy(nine)] }, withMeal, del, D(10, 1)).update!;
  check("meal: a meal added after the miss, then the missed one removed: the added one carries it",
    eq(u["mealMoves.nine"], { at: D(10), time: "09:00", from: D(8) }) && eq(u["mealRemoved.bf"], { at: D(10, 1), time: "08:00" }));
  u = feedingChanges(sched, { ...sched, scheduleItems: [copy(bf)] }, sched, del, D(10)).update!;
  check("meal: one removed before its time owes nothing", eq(u["mealRemoved.dn"], { at: D(10), time: "18:00" }));
  check("meal: fed today, removed: owes nothing (review fl61 #1)", !mealRemovals(sched!, { ...sched, scheduleItems: [dn] }, sched!, D(10), undefined, () => true, new Set(["bf"])).removed.bf.from
    && !!mealRemovals(sched!, { ...sched, scheduleItems: [dn] }, sched!, D(10), undefined, () => true, new Set(["dn"])).removed.bf.from);
  check("meal: not served today owes nothing", !mealRemovals(sched!, { ...sched, scheduleItems: [dn] }, sched!, D(10), undefined, () => false).removed.bf.from);
  const addedLate: Schedule = { ...sched, mealAdded: { bf: D(9), dn: D(9) } };
  check("meal: added after its time, removed: owes nothing", !mealRemovals(addedLate!, { ...addedLate, scheduleItems: [dn] }, addedLate!, D(10)).removed.bf.from);
  const heirSched: Schedule = { ...sched, scheduleItems: [dn, neu], mealAdded: { dn: new Date(2026, 10, 1), neu: D(10, 5) }, mealMoves: { neu: { at: D(10, 5), time: "08:00", from: D(8) } } };
  check("meal: the meal that took a miss over, removed, still owes it", same(mealRemovals(heirSched!, { ...heirSched, scheduleItems: [dn] }, heirSched!, D(11)).removed.neu.from, D(8)));
  // Fresh list 62 O2 (review fl61 #6): the meal that took a miss over keeps it when retimed that day
  const neu9 = { ...neu, time: t(9) };
  let mv = mealMoves(heirSched, [dn, neu9], heirSched, undefined, D(10, 30));
  check("meal: the meal that took a miss over, moved that day: the move keeps the miss and is marked", eq(mv["mealMoves.neu"], { at: D(10, 30), time: "09:00", from: D(8), took: true }));
  const retimed: Schedule = { ...heirSched, scheduleItems: [dn, neu9], mealMoves: { neu: mv["mealMoves.neu"] } };
  mv = mealMoves(retimed, [dn, { ...neu, time: t(11) }], retimed, undefined, D(10, 45));
  check("... moved a second time that day: the same", eq(mv["mealMoves.neu"], { at: D(10, 45), time: "11:00", from: D(8), took: true }));
  check("... removed after the retime: the miss is noted again", same(mealRemovals(retimed!, { ...retimed, scheduleItems: [dn] }, retimed!, D(11)).removed.neu.from, D(8)));
  const nextDay = new Date(D(7).getTime() + 86400_000);
  mv = mealMoves(retimed, [dn, { ...neu, time: t(12) }], retimed, undefined, nextDay);
  check("... moved the next day: a plain move, no mark", !("took" in mv["mealMoves.neu"]) && same(mv["mealMoves.neu"].from, new Date(D(9).getTime() + 86400_000)));
  const movedOnly: Schedule = { ...sched, mealMoves: { bf: { at: D(10), time: "08:00", from: D(7) } } };
  mv = mealMoves(movedOnly, [{ ...bf, time: t(9) }, dn], movedOnly, undefined, D(10, 30));
  check("meal: one that only moved after a miss gets no mark when moved again", eq(mv["mealMoves.bf"], { at: D(10, 30), time: "09:00", from: D(7) }));
  // (review fl61 #10): a miss is handed only to a meal served today
  const wk = { id: "wk", time: t(8), portion: "1" }, sv = { id: "sv", time: t(9), portion: "1" };
  const servedIf = (r: unknown) => !r;
  let rm = mealRemovals(sched!, { ...sched, scheduleItems: [dn, wk], mealDays: { wk: { weekdays: [0] } } }, sched!, D(10), undefined, servedIf);
  check("meal: a new meal not served today takes nothing, the note keeps the miss", eq(rm.inherited, {}) && eq(rm.removed, { bf: { at: D(10), time: "08:00", from: D(8) } }));
  const waiting: Schedule = { ...sched, scheduleItems: [dn, wk], mealDays: { wk: { weekdays: [0] } }, mealAdded: { ...sched!.mealAdded, wk: D(10) }, mealRemoved: { bf: rm.removed.bf as never } };
  rm = mealRemovals(waiting!, { ...waiting, scheduleItems: [dn, wk, sv] }, waiting!, D(10, 5), undefined, servedIf);
  check("... a meal served today added later that day takes it", eq(rm.inherited, { sv: { at: D(10, 5), time: "09:00", from: D(8) } }) && eq(rm.removed, { bf: { at: D(10), time: "08:00" } }));
  rm = mealRemovals(sched!, { ...sched, scheduleItems: [dn, wk, sv], mealDays: { wk: { weekdays: [0] } } }, sched!, D(10), undefined, servedIf);
  check("meal: of two new meals, the one served today takes it", eq(Object.keys(rm.inherited), ["sv"]));
  const earlyWk: Schedule = { ...sched, scheduleItems: [bf, wk], mealDays: { wk: { weekdays: [0] } }, mealAdded: { bf: new Date(2026, 10, 1), wk: D(9) } };
  rm = mealRemovals(earlyWk!, { ...earlyWk, scheduleItems: [wk] }, earlyWk!, D(10), undefined, servedIf);
  check("meal: one added earlier today but not served today takes nothing", eq(rm.inherited, {}) && same(rm.removed.bf.from, D(8)));
  // Pruning counts from the removal (fl60 #17a)
  const longAgo = new Date(2026, 10, 1);
  const pr: Schedule = { ...sched, scheduleItems: [dn], mealAdded: { bf: longAgo, dn: longAgo, older: longAgo }, mealMoves: { bf: { at: longAgo, time: "08:00" } },
    mealRemoved: { bf: { at: D(10), time: "08:00" }, older: { at: new Date(2026, 11, 5), time: "07:00" } } };
  u = feedingChanges(pr, { ...pr, scheduleItems: [{ ...dn, portion: "2" }] }, pr, del, D(12)).update!;
  check("prune: a meal removed this morning keeps its month-old stamps; one removed three days ago loses them, and its note",
    !("mealAdded.bf" in u) && !("mealMoves.bf" in u) && !("mealRemoved.bf" in u) && u["mealAdded.older"] === DEL && u["mealRemoved.older"] === DEL);
  const back: Schedule = { ...pr, scheduleItems: [dn, bf] };
  u = feedingChanges(back, { ...back, scheduleItems: [{ ...dn, portion: "2" }, copy(bf)] }, back, del, D(12)).update!;
  check("prune: a meal back on the list loses its removal note and keeps its stamps", u["mealRemoved.bf"] === DEL && !("mealAdded.bf" in u));
}

// List 63 #i-6: stored text with another case or spaces is that frequency
{
  check("#i-6 frequencyOf", frequencyOf(" weekly ") === "Weekly" && frequencyOf("EVERY OTHER DAY") === "Every Other Day"
    && frequencyOf("Once Daily") === null && frequencyOf(undefined) === null && frequencyOf(3) === null);
  check("#i-6 a new medication's \"twice daily\" saved as Twice Daily", newMedication("rex", { medicationName: "G", frequency: "twice daily", scheduledTimes: [] }, "ID3").frequency === "Twice Daily");
  const odd = { ...med, frequency: "Once Daily" };
  check("#i-6 the stored text kept isn't written", !("frequency" in medicationChanges(odd, { ...odd, dosage: "2 mg" }, odd, del)));
  check("#i-6 \" weekly \" picked as Weekly is saved Weekly", medicationChanges({ ...med, frequency: " weekly " }, { ...med, frequency: "Weekly" }, { ...med, frequency: " weekly " }, del).frequency === "Weekly");
}

// List 63 O5 (O4 findings 2 and 3)
{
  check("O5 #2 the stored frequency shows as its label", frequencyLabel(" weekly") === "Weekly" && frequencyLabel("twice daily") === "Twice Daily");
  check("O5 #2 text no app writes shows as stored (trimmed); none is empty", frequencyLabel(" Once Daily ") === "Once Daily" && frequencyLabel(undefined) === "Custom" && frequencyLabel(3) === "Custom" && frequencyLabel("  ") === "Custom");
  check("D25 a stored Custom reads and shows as Custom, as the app", frequencyOf("Custom") === "Custom" && frequencyOf(" custom ") === "Custom" && frequencyLabel("custom") === "Custom");
  const noon = { id: "noon", time: new Date(2026, 0, 1, 12), portion: "1 cup" };
  const added = feedingChanges(base, { ...base, scheduleItems: [copy(am), copy(pm), noon] }, base, del);
  const order = (added.update!.scheduleItems as { id: string }[]).map((m) => m.id).join();
  check("O5 #3 a meal added is saved in clock order", order === "am,noon,pm");
  const kept = feedingChanges(base, { ...base, scheduleItems: [{ ...am, portion: "2 cups" }, copy(pm)] }, { ...base, scheduleItems: [am, pm, lunch] }, del);
  check("O5 #3 one added elsewhere goes in clock order too", (kept.update!.scheduleItems as { id: string }[]).map((m) => m.id).join() === "am,lunch,pm");
  const unsorted: Schedule = { ...base, scheduleItems: [pm, am] };
  const none = feedingChanges(unsorted, { ...unsorted, scheduleItems: [copy(pm), copy(am)], mealDays: {} }, unsorted, del);
  check("O5 #3 a list stored out of order is not rewritten by a save that changes nothing", Object.keys(none.update!).length === 0);
}

{
  const odd = { ...med, frequency: " weekly " };
  let threw = false;
  try {
    const out = medicationChanges(odd, { ...odd, frequency: "Weekly", notes: "with food" }, { ...odd, frequency: "Daily" }, del);
    check("O5 review ii-1 a save that doesn't change the frequency keeps the other phone's", out.frequency === undefined && out.notes === "with food");
  } catch { threw = true; }
  check("O5 review ii-1 ... and is not refused as changed elsewhere", !threw);
}

// List 64 O5 (O4 finding 1): the daily frequencies follow the number of times, as the app's editor keeps them
{
  check("O5 fl64 Three Times Daily with two times left reads Twice Daily", frequencyForTimes("Three Times Daily", 2) === "Twice Daily");
  check("O5 fl64 ... with one time left reads Daily", frequencyForTimes("Three Times Daily", 1) === "Daily" && frequencyForTimes("Twice Daily", 1) === "Daily");
  check("O5 fl64 a time added to Twice Daily reads Three Times Daily; a fourth stays Three Times Daily", frequencyForTimes("Twice Daily", 3) === "Three Times Daily" && frequencyForTimes("Three Times Daily", 4) === "Three Times Daily");
  check("O5 fl64 a time added to Daily reads Twice Daily", frequencyForTimes("Daily", 2) === "Twice Daily");
  check("O5 fl64 other frequencies and stored text stay as picked", frequencyForTimes("Weekly", 2) === "Weekly" && frequencyForTimes("Every Other Day", 3) === "Every Other Day" && frequencyForTimes("Once Daily", 2) === "Once Daily");
}

// List 67 #6 (review fl66 i-2): the stamps are saved key by key against the copy the save was worked out from, so a
// stale (cached, offline) copy can't drop a stamp or removal note another phone wrote meanwhile
{
  const at = (h: number, m = 0) => new Date(2026, 11, 8, h, m);
  const eq = same;
  const mine = { at: at(7), from: at(6), fromKey: "0600" };
  const copy = { id: "m", scheduledTimes: [], timesAdded: { "1000": mine, "0800": { at: at(7, 20) } }, timesRemoved: { "0600": { at: at(7) } } } as never;
  const w = stampKeyWrites({ notes: "x", timesAdded: { "1000": mine, "1200": { at: at(9) } }, timesRemoved: { "0600": { at: at(7) }, "1100": { at: at(9) } } }, copy, del);
  check("fl67 #6 only the keys that changed are written, as field paths; other fields as they were",
    eq(Object.keys(w).sort(), ["notes", "timesAdded.0800", "timesAdded.1200", "timesRemoved.1100"]) && w.notes === "x");
  check("fl67 #6 ... a stamp the copy has on a time not saved is deleted by key, a new one set",
    w["timesAdded.0800"] === DEL && eq(w["timesAdded.1200"], { at: at(9) }) && eq(w["timesRemoved.1100"], { at: at(9) }));
  // Phone B's 9:00 stamp, only on the server: applied, the writes leave it
  const server: Record<string, unknown> = { "1000": mine, "0800": { at: at(7, 20) }, "0900": { at: at(8, 45), from: at(8) } };
  for (const [k, v] of Object.entries(w)) if (k.startsWith("timesAdded.")) { if (v === DEL) delete server[k.slice(11)]; else server[k.slice(11)] = v; }
  check("fl67 #6 ... a stamp only the server has stays", eq(Object.keys(server).sort(), ["0900", "1000", "1200"]));
  check("fl67 #6 nothing changed in the maps: no stamp key written",
    eq(stampKeyWrites({ timesAdded: { "1000": mine, "0800": { at: at(7, 20) } } }, copy, del), {}));
  // List 67 O5 (review ii-1): phone A's copy has Monday's 8:00 removal note; on Wednesday phone B put 8:00 back and took it
  // off again (a fresh note, with its miss). A, stale, saves at 10:30 adding 2 PM: its copy's note is past two days and
  // dropped from the map it means to leave, but deleting the key deleted B's note and the miss
  {
    const wed = (h: number, m = 0) => new Date(2026, 11, 9, h, m);
    const old = { id: "m", scheduledTimes: [], timesRemoved: { "0800": { at: new Date(2026, 11, 7, 9) }, "0900": { at: wed(8) } } } as never;
    const ow = stampKeyWrites({ timesRemoved: { "0900": { at: wed(8) }, "1400": { at: wed(10, 30) } } }, old, del, wed(10, 30));
    check("fl67 O5 ii-1 a removal note dropped for its age isn't deleted (another phone may have written it anew)",
      eq(Object.keys(ow).sort(), ["timesRemoved.1400"]));
    check("fl67 O5 ii-1 ... one dropped for another reason still is",
      stampKeyWrites({ timesRemoved: { "1400": { at: wed(10, 30) } } }, old, del, wed(10, 30))["timesRemoved.0900"] === DEL);
    const many: Record<string, unknown> = {};
    for (let i = 0; i < 101; i++) many[String(1000 + i).padStart(4, "0")] = { at: new Date(2026, 10, 1) };
    const mw = stampKeyWrites({ timesRemoved: {} }, { id: "m", scheduledTimes: [], timesRemoved: many } as never, del, wed(10, 30));
    check("fl67 O5 ii-1 ... past 100 notes in the copy the old ones are deleted (the rules' cap is 200)", Object.keys(mw).length === 101);
    check("fl67 O5 ii-1 ... timesAdded stamps on times not saved are deleted whatever their age",
      stampKeyWrites({ timesAdded: {} }, { id: "m", scheduledTimes: [], timesAdded: { "0800": { at: new Date(2026, 11, 1) } } } as never, del, wed(10, 30))["timesAdded.0800"] === DEL);
  }
  // Review fl68 L-2 (list 69 #8): written whole, a stale copy's null dropped the stamps another phone had since
  // written as a map; a key write replaces a stored null just the same (emulator: web-stamps-rules-test)
  check("fl69 #8 a stored null with stamps to add: written key by key, not whole",
    eq(stampKeyWrites({ timesAdded: { "1200": { at: at(9) } } }, { id: "m", timesAdded: null } as never, del), { "timesAdded.1200": { at: at(9) } }));
  check("fl69 #8 ... a removal note too, beside a dose change; a key that isn't HHmm is no add (nothing written)",
    eq(stampKeyWrites({ dosage: "2 mg", timesRemoved: { "0800": { at: at(9) } }, timesAdded: { "8:00": { at: at(9) } } },
      { id: "m", timesAdded: null, timesRemoved: "x" } as never, del), { dosage: "2 mg", "timesRemoved.0800": { at: at(9) } }));
  // Review fl69 L-3 (list 70 #8, as the app's #6): a save that adds no stamp deleted a stored null whole, and
  // from a stale (offline-cache) copy that dropped the map another phone had written since. Now nothing is
  // written there; the rules let the untouched null stay (stampMapOrUntouched).
  {
    const nul = { id: "m", scheduledTimes: [], timesAdded: null, timesRemoved: null } as never;
    check("fl70 #8 a stored null and nothing to add (a dose edit): the field isn't written, never deleted whole",
      eq(stampKeyWrites({ dosage: "2 mg" }, nul, del), { dosage: "2 mg" }));
    check("fl70 #8 ... a string or a list too; a stored map or none is left alone",
      eq(stampKeyWrites({ dosage: "2 mg" }, { id: "m", timesAdded: "x", timesRemoved: [1] } as never, del), { dosage: "2 mg" })
        && eq(stampKeyWrites({ dosage: "2 mg" }, { id: "m", timesAdded: { "0800": { at: at(7) } } } as never, del), { dosage: "2 mg" }));
    check("fl70 #8 ... an empty map to write: nothing written either",
      eq(stampKeyWrites({ timesAdded: {} }, nul, del), {}));
    // Review fl69 L-2 (list 70 #7): the stamps of the times taken off are deleted key by key on a stored null
    check("fl70 #7 a stored null: the taken-off times' timesAdded keys are deleted key by key, beside an add; odd keys skipped",
      eq(stampKeyWrites({ timesAdded: { "1200": { at: at(9) } } }, nul, del, new Date(), ["0800", "08.00"]),
        { "timesAdded.1200": { at: at(9) }, "timesAdded.0800": DEL }));
    check("fl70 #7 ... on a stored map the deletes come from the copy as before (dropped adds nothing)",
      eq(stampKeyWrites({ timesAdded: { "1200": { at: at(9) } } }, { id: "m", timesAdded: { "1200": { at: at(9) } } } as never, del, new Date(), ["0800"]), {}));
    check("fl70 #7 timesTaken: the opened copy's times not on the saved one",
      eq(timesTaken({ id: "m", scheduledTimes: [at(8), at(20)] } as never, { id: "m", scheduledTimes: [at(20), at(12)] } as never), [timeKey(at(8))]));
  }
  check("fl67 #6 no stored map: keys set one by one", eq(stampKeyWrites({ timesAdded: { "1200": { at: at(9) } } }, { id: "m" } as never, del), { "timesAdded.1200": { at: at(9) } }));
  check("fl67 #6 a key that isn't HHmm digits is never written as a path",
    eq(stampKeyWrites({ timesAdded: { "08.00": { at: at(9) } } }, { id: "m", timesAdded: {} } as never, del), {}));
  // The stray cleanup on any save (list 66 #5) comes out as deletes of those keys
  const strayMed = { ...newMedication("p", { medicationName: "A", dosage: "1", frequency: "Daily", scheduledTimes: [new Date(2026, 0, 1, 10)], startDate: new Date(2026, 0, 1), notes: "", isActive: true }), timesAdded: { "1000": mine, "0800": { at: at(7, 20) } } };
  const sc = medicationChanges(strayMed, { ...strayMed, notes: "y" }, strayMed, del, at(9));
  const sw = stampKeyWrites(sc, strayMed, del);
  check("fl67 #6 the stray cleanup is a delete of the stray key only", sw["timesAdded.0800"] === DEL && !("timesAdded.1000" in sw) && !("timesAdded" in sw));
}

{ // review fl83 c-6: the first hour after a 23-hour day (New York, 8 Mar 2026): yesterday is that day
  const now = new Date("2026-03-09T04:30:00Z");          // 12:30 AM EDT, 9 Mar
  const pausedSince = new Date("2026-03-09T00:00:00Z");  // 8:00 PM EDT, 8 Mar
  check("c-6 resume: the 11 PM dose of the 23-hour day fell in the pause: stamped",
    resumeStamped(["2300"], [], pausedSince, now, "America/New_York").join() === "2300");
}
console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
