// Checks for app/app/logHistory.ts (dose and feeding history on a pet's page, list 75 #8).
// Run: node scripts/log-history-test.mts
import * as T from "../app/app/today.ts";
import { buildHistory, coveredFrom, pageStart, oldestDay, splitLinkNote, noteKeepingLinkCredit, PAGE_LIMIT, type HistoryRow } from "../app/app/logHistory.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const tz = "America/Los_Angeles";
const at = (d: number, h: number, mi = 0) => T.dateIn(2026, 11, d, h, mi, tz); // December 2026, pet's clock
const now = at(12, 18);

const apoquel = { id: "apo", medicationName: "Apoquel", dosage: "5 mg", frequency: "Daily", isActive: true,
  scheduledTimes: [at(1, 8)], startDate: at(1, 0), createdAt: at(1, 6) };
const insulin = { id: "ins", medicationName: "Insulin", dosage: "2 units", frequency: "Daily", isActive: true,
  scheduledTimes: [at(7, 20)], startDate: at(7, 0), createdAt: at(7, 10) };
const dose = (id: string, med: string, due: Date, given: Date, extra: object = {}) =>
  ({ id, scheduleId: med, scheduledTime: due, actualTime: given, ownerId: "u1", wasGiven: true, notes: "", ...extra });
const medicationLogs = [
  dose("a12", "apo", at(12, 8), at(12, 8, 2)),
  dose("a11", "apo", at(11, 8), at(11, 8, 5)),
  dose("a10", "apo", at(10, 8), at(10, 9, 10)),                       // 70 min late
  dose("a9", "apo", at(9, 8), at(9, 8), { wasGiven: false, changedBy: "u2", changedAt: at(9, 8, 30) }),
  // Dec 8: nothing (missed)
  dose("a5", "apo", at(5, 8), at(5, 8)),
  // Dec 3: nothing, before the first one logged (Dec 5)
  dose("extra", "apo", at(11, 14), at(11, 14)),                       // at no listed time
  dose("i11", "ins", at(11, 20), at(11, 20, 1), { glucose: 320, notes: "Ate well" }),
  dose("i10", "ins", at(10, 20), at(11, 7), { ownerId: "link:abc", notes: "Given by Sam (sitter link). Vomited after" }), // next morning
  // Insulin Dec 9: nothing (missed); Dec 8, 7: nothing either
  dose("gone", "deleted-med", at(11, 12), at(11, 12), { medicationName: "Old Drops", dosage: "1 drop" }),
];
const feeding = { scheduleItems: [{ id: "am", time: at(1, 7), portion: "1 cup" }] };
const meal = (day: number, amount: T.FeedingAmount, h = 7, mi = 5) => ({ ...T.feedingLogDoc("rex", "am", "u1", "Priya", at(day, h, mi), amount, at(day, 7), tz).data, id: T.feedingLogId("am", at(day, 7), tz) });
const feedingLogs = [meal(12, "all"), meal(11, "some"), meal(9, "all", 9, 0)];

const days = buildHistory(T, {
  petId: "rex", petName: "Rex", timeZone: tz, feeding, medications: [apoquel, insulin], feedingLogs: feedingLogs as never, medicationLogs: medicationLogs as never,
  names: { u1: "Priya", u2: "Marcus" }, loadedFrom: at(2, 0), now,
});
const day = (d: number) => days.find((x) => T.sameDay(x.day, at(d, 12), tz))!;
const row = (d: number, pred: (r: HistoryRow) => boolean) => day(d)?.rows.find(pred);
const apoOn = (d: number) => row(d, (r) => r.title === "Apoquel" && !r.unscheduled);
const insOn = (d: number) => row(d, (r) => r.title === "Insulin");
const mealOn = (d: number) => row(d, (r) => r.kind === "feeding" && !r.unscheduled);

check("days newest first, today back to the loaded start", T.sameDay(days[0].day, now, tz) && T.sameDay(days[days.length - 1].day, at(2, 12), tz) && days.length === 11);
check("today: Apoquel given by Priya", apoOn(12)?.status.kind === "done" && (apoOn(12)!.status as { by: string }).by === "Priya");
check("on time isn't late", (apoOn(11)!.status as { lateMinutes: number | null }).lateMinutes === null);
check("70 min after its time reads late", (apoOn(10)!.status as { lateMinutes: number | null }).lateMinutes === 70);
check("skipped: by who marked it, not given", apoOn(9)?.status.kind === "skipped" && (apoOn(9)!.status as { by: string }).by === "Marcus");
check("Dec 8: missed, nothing logged", apoOn(8)?.status.kind === "missed");
check("a missed dose has no log and isn't given", !apoOn(8)?.logId);
// D26: the owner of the log is who gave it, as the app reads it, not a givenBy that differs
const other = buildHistory(T, { petId: "rex", petName: "Rex", timeZone: tz, medications: [apoquel], feedingLogs: [],
  medicationLogs: [dose("d26", "apo", at(12, 8), at(12, 8, 5), { ownerId: "u2", givenBy: "u1" })] as never,
  names: { u1: "Priya", u2: "Marcus" }, loadedFrom: at(12, 0), now });
check("a dose whose givenBy differs names its ownerId", other[0].rows.some((r) => r.status.kind === "done" && (r.status as { by: string }).by === "Marcus"));
check("Dec 3: before the first one logged here, 'nothing logged', not missed", apoOn(3)?.status.kind === "notLogged");
check("an extra dose at no listed time is listed, not dropped", row(11, (r) => r.logId === "extra")?.unscheduled === true);
check("a deleted medication's dose is listed under its saved name", row(11, (r) => r.logId === "gone")?.title === "Old Drops");
check("glucose and note shown with the dose", insOn(11)?.glucose === 320 && insOn(11)?.note === "Ate well");
check("today's 8 PM insulin isn't due yet", insOn(12)?.status.kind === "notYet");
check("insulin given the next morning counts for its night, late", insOn(10)?.status.kind === "done" && ((insOn(10)!.status as { lateMinutes: number }).lateMinutes === 660));
check("a sitter link's dose names the sitter and keeps only the note", (insOn(10)!.status as { by: string }).by === "Sam" && insOn(10)?.note === "Vomited after");
check("insulin Dec 9: nothing logged (first logged here Dec 10), not missed", insOn(9)?.status.kind === "notLogged");
check("insulin before it was added (Dec 6) isn't listed", !insOn(6));
check("Dec 7: added at 10 AM for 8 PM: owed, nothing logged before", insOn(7)?.status.kind === "notLogged");
check("meal today fed", mealOn(12)?.status.kind === "done");
check("meal Dec 11: ate some", (mealOn(11)!.status as { amount?: string }).amount === "some");
check("meal Dec 9: fed at 9 for 7, 2 h late", (mealOn(9)!.status as { lateMinutes: number | null }).lateMinutes === 120);
check("meal Dec 10: missed", mealOn(10)?.status.kind === "missed");
check("meal Dec 8: before the first meal logged, nothing logged", mealOn(8)?.status.kind === "notLogged");
check("rows in time order", day(11).rows.map((r) => r.time.getTime()).every((t, i, a) => i === 0 || a[i - 1] <= t));
check("no row anywhere is done without a log", days.every((d) => d.rows.every((r) => r.status.kind !== "done" || !!r.logId)));
check("every log is shown once", (() => { const ids = days.flatMap((d) => d.rows.map((r) => r.logId).filter(Boolean)); return new Set(ids).size === ids.length && ids.length === medicationLogs.length + feedingLogs.length; })());

// Overdue on today, before it's an hour late
{
  const early = buildHistory(T, { petId: "rex", petName: "Rex", timeZone: tz, feeding: null, medications: [apoquel], feedingLogs: [], medicationLogs: [dose("a5", "apo", at(5, 8), at(5, 8))] as never,
    names: {}, loadedFrom: at(12, 0), now: at(12, 8, 30) });
  check("today 30 min past its time: overdue, not missed", early[0].rows[0]?.status.kind === "overdue");
  const later = buildHistory(T, { petId: "rex", petName: "Rex", timeZone: tz, feeding: null, medications: [apoquel], feedingLogs: [], medicationLogs: [dose("a5", "apo", at(5, 8), at(5, 8))] as never,
    names: {}, loadedFrom: at(12, 0), now: at(12, 9, 30) });
  check("an hour and a half past: missed", later[0].rows[0]?.status.kind === "missed");
}

// Paging
{
  const first = pageStart(T, now, null, tz);
  check("first page: today and the 7 days before", first.getTime() === at(5, 0).getTime());
  check("next page: a week further back", T.sameDay(pageStart(T, now, first, tz), T.dateIn(2026, 10, 28, 12, 0, tz), tz));
  check("never past 90 days", pageStart(T, now, T.dateIn(2026, 8, 15, 0, 0, tz), tz).getTime() === oldestDay(T, now, tz).getTime());
  check("90 days back is Sep 13", T.sameDay(oldestDay(T, now, tz), T.dateIn(2026, 8, 13, 12, 0, tz), tz));
  check("an answer under the limit covers its whole page", coveredFrom(T, first, PAGE_LIMIT - 1, at(5, 9), tz).getTime() === first.getTime());
  check("a full answer covers only the days after its oldest log", coveredFrom(T, first, PAGE_LIMIT, at(8, 9), tz).getTime() === at(9, 0).getTime());
}

// Notes
check("link note split", JSON.stringify(splitLinkNote("Given by Sam (sitter link). Vomited after")) === JSON.stringify({ name: "Sam", rest: "Vomited after" }));
check("plain note isn't a link note", splitLinkNote("Gave 2 units") === null);
check("new note keeps the sitter's credit", noteKeepingLinkCredit("Given by Sam (sitter link)", " Ate well ") === "Given by Sam (sitter link). Ate well");
check("clearing it keeps the credit", noteKeepingLinkCredit("Given by Sam (sitter link). Old", "") === "Given by Sam (sitter link)");
check("a plain note is replaced", noteKeepingLinkCredit("Old", "New") === "New");

// List 83 D12: a dose due while the medication was paused isn't late or missed; one before the pause is
{
  const tz = "America/New_York";
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 12, h + 5, m));
  const resumed = { id: "m", medicationName: "Apoquel", frequency: "Daily", isActive: true, scheduledTimes: [at(9, 30), at(11)],
    startDate: new Date(2026, 0, 1), pauses: [{ from: at(10), to: at(11, 30) }, null, { from: "x" }] } as unknown as T.LateMedication;
  const slots = [at(9, 30), at(11)], now = at(13);
  check("D12 pauseCovering: inside, not at the resume, not before", !!T.pauseCovering(resumed, at(11)) && !T.pauseCovering(resumed, at(11, 30)) && !T.pauseCovering(resumed, at(9, 30)));
  check("D12 the dose before the pause is late", T.doseLate(resumed, at(9, 30), [], slots, now, tz).lateAt !== null);
  check("D12 the dose inside the pause isn't", T.doseLate(resumed, at(11), [], slots, now, tz).lateAt === null);
  check("D12 never paused, it is", T.doseLate({ ...resumed, pauses: undefined }, at(11), [], slots, now, tz).lateAt !== null);
}

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
