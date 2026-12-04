// Dose instants on clock-change days are the app's, like the server's
// (review 2026-12-04-fl40 #1, Fresh list 41 #1; app/app/today.ts dateIn).
// Expected values come from a Swift port of MedicationSchedule.scheduledDates /
// logTime(forDue:) / dueTime(ofLogTime:), the same table as the app repo's
// functions/scripts/dose-dst-rule-test.cjs.
// Run: NODE_NO_WARNINGS=1 node scripts/dose-dst-rule-test.mts
import { dateIn, todayAt, doseLogTime, mealClockTime, startOfDay, nextOccurrence, tasksFor } from "../app/app/today.ts";
import { dayAt } from "../app/app/links.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const iso = (ms: number) => new Date(ms).toISOString();

// [pet zone, schedule's clock zone, y, m, d, h, mi, stored time, now (noon on the pet's day),
//  app due (scheduledDates), app log (logTime(forDue:)), app dueTime(ofLogTime: log)]
const cases: [string, string, number, number, number, number, number, number, number, number, number, number][] = [
  ["America/Los_Angeles", "America/Los_Angeles", 2026, 3, 8, 2, 0, 1768471200000, 1772996400000, 1772964000000, 1772964000000, 1772964000000],
  ["America/Los_Angeles", "Asia/Kolkata", 2026, 3, 8, 2, 0, 1768422600000, 1772996400000, 1772964000000, 1772919000000, 1772964000000],
  ["Asia/Kolkata", "America/Los_Angeles", 2026, 3, 8, 2, 0, 1768471200000, 1772951400000, 1772915400000, 1772964000000, 1772919000000],
  ["America/Los_Angeles", "America/Los_Angeles", 2026, 3, 8, 2, 30, 1768473000000, 1772996400000, 1772964000000, 1772964000000, 1772964000000],
  ["America/Los_Angeles", "Asia/Kolkata", 2026, 3, 8, 2, 30, 1768424400000, 1772996400000, 1772964000000, 1772919000000, 1772964000000],
  ["Asia/Kolkata", "America/Los_Angeles", 2026, 3, 8, 2, 30, 1768473000000, 1772951400000, 1772917200000, 1772965800000, 1772920800000],
  ["America/New_York", "America/New_York", 2026, 3, 8, 2, 0, 1768460400000, 1772985600000, 1772953200000, 1772953200000, 1772953200000],
  ["America/New_York", "Asia/Kolkata", 2026, 3, 8, 2, 0, 1768422600000, 1772985600000, 1772953200000, 1772919000000, 1772953200000],
  ["Asia/Kolkata", "America/New_York", 2026, 3, 8, 2, 0, 1768460400000, 1772951400000, 1772915400000, 1772953200000, 1772919000000],
  ["America/New_York", "America/New_York", 2026, 3, 8, 2, 30, 1768462200000, 1772985600000, 1772953200000, 1772953200000, 1772953200000],
  ["America/New_York", "Asia/Kolkata", 2026, 3, 8, 2, 30, 1768424400000, 1772985600000, 1772953200000, 1772919000000, 1772953200000],
  ["Asia/Kolkata", "America/New_York", 2026, 3, 8, 2, 30, 1768462200000, 1772951400000, 1772917200000, 1772955000000, 1772920800000],
  ["America/Denver", "America/Denver", 2026, 3, 8, 2, 0, 1768467600000, 1772992800000, 1772960400000, 1772960400000, 1772960400000],
  ["America/Denver", "Asia/Kolkata", 2026, 3, 8, 2, 0, 1768422600000, 1772992800000, 1772960400000, 1772919000000, 1772960400000],
  ["Asia/Kolkata", "America/Denver", 2026, 3, 8, 2, 0, 1768467600000, 1772951400000, 1772915400000, 1772960400000, 1772919000000],
  ["America/Denver", "America/Denver", 2026, 3, 8, 2, 30, 1768469400000, 1772992800000, 1772960400000, 1772960400000, 1772960400000],
  ["America/Denver", "Asia/Kolkata", 2026, 3, 8, 2, 30, 1768424400000, 1772992800000, 1772960400000, 1772919000000, 1772960400000],
  ["Asia/Kolkata", "America/Denver", 2026, 3, 8, 2, 30, 1768469400000, 1772951400000, 1772917200000, 1772962200000, 1772920800000],
  ["Europe/London", "Europe/London", 2026, 10, 25, 1, 0, 1768438800000, 1792929600000, 1792886400000, 1792886400000, 1792886400000],
  ["Europe/London", "Asia/Kolkata", 2026, 10, 25, 1, 0, 1768419000000, 1792929600000, 1792886400000, 1792870200000, 1792886400000],
  ["Asia/Kolkata", "Europe/London", 2026, 10, 25, 1, 0, 1768438800000, 1792909800000, 1792870200000, 1792886400000, 1792870200000],
  ["Europe/London", "Europe/London", 2026, 10, 25, 1, 30, 1768440600000, 1792929600000, 1792888200000, 1792888200000, 1792888200000],
  ["Europe/London", "Asia/Kolkata", 2026, 10, 25, 1, 30, 1768420800000, 1792929600000, 1792888200000, 1792872000000, 1792888200000],
  ["Asia/Kolkata", "Europe/London", 2026, 10, 25, 1, 30, 1768440600000, 1792909800000, 1792872000000, 1792888200000, 1792872000000],
  ["Australia/Sydney", "Australia/Sydney", 2026, 4, 5, 2, 0, 1768402800000, 1775354400000, 1775314800000, 1775314800000, 1775314800000],
  ["Australia/Sydney", "Asia/Kolkata", 2026, 4, 5, 2, 0, 1768422600000, 1775354400000, 1775314800000, 1775334600000, 1775314800000],
  ["Asia/Kolkata", "Australia/Sydney", 2026, 4, 5, 2, 0, 1768402800000, 1775370600000, 1775334600000, 1775314800000, 1775334600000],
  ["Australia/Sydney", "Australia/Sydney", 2026, 4, 5, 2, 30, 1768404600000, 1775354400000, 1775316600000, 1775316600000, 1775316600000],
  ["Australia/Sydney", "Asia/Kolkata", 2026, 4, 5, 2, 30, 1768424400000, 1775354400000, 1775316600000, 1775336400000, 1775316600000],
  ["Asia/Kolkata", "Australia/Sydney", 2026, 4, 5, 2, 30, 1768404600000, 1775370600000, 1775336400000, 1775316600000, 1775336400000],
  ["Pacific/Auckland", "Pacific/Auckland", 2026, 4, 5, 2, 0, 1768395600000, 1775347200000, 1775307600000, 1775307600000, 1775307600000],
  ["Pacific/Auckland", "Asia/Kolkata", 2026, 4, 5, 2, 0, 1768422600000, 1775347200000, 1775307600000, 1775334600000, 1775307600000],
  ["Asia/Kolkata", "Pacific/Auckland", 2026, 4, 5, 2, 0, 1768395600000, 1775370600000, 1775334600000, 1775307600000, 1775334600000],
  ["Pacific/Auckland", "Pacific/Auckland", 2026, 4, 5, 2, 30, 1768397400000, 1775347200000, 1775309400000, 1775309400000, 1775309400000],
  ["Pacific/Auckland", "Asia/Kolkata", 2026, 4, 5, 2, 30, 1768424400000, 1775347200000, 1775309400000, 1775336400000, 1775309400000],
  ["Asia/Kolkata", "Pacific/Auckland", 2026, 4, 5, 2, 30, 1768397400000, 1775370600000, 1775336400000, 1775309400000, 1775336400000],
];
for (const [pet, clock, y, m, d, h, mi, stored, now, due, log, back] of cases) {
  const name = `${pet}${clock === pet ? "" : ` (clock ${clock})`} ${y}-${m}-${d} ${h}:${String(mi).padStart(2, "0")}`;
  const med = { timesZone: clock };
  const slot = todayAt(mealClockTime(new Date(stored), med, pet), new Date(now), pet);
  check(`${name}: dose row at the app's ${iso(due)} (got ${slot.toISOString()})`, slot.getTime() === due);
  check(`${name}: logged at the app's ${iso(log)}`, doseLogTime(slot, med, pet).getTime() === log);
  check(`${name}: its log read back as the app does ${iso(back)}`, mealClockTime(new Date(log), med, pet).getTime() === back);
}

// The Today list: the dose row and its log ID for a 2:30 AM LA dose on Mar 8
const ts = (date: Date) => ({ toDate: () => date });
const LA = "America/Los_Angeles";
const med = { id: "m1", medicationName: "Pill", dosage: "1", frequency: "Daily", isActive: true, timesZone: LA,
  scheduledTimes: [ts(new Date("2026-01-15T10:30:00Z"))], startDate: ts(new Date("2026-01-01T12:00:00Z")) };
const rows = tasksFor({ petId: "rex", petName: "Rex", timeZone: LA, feeding: null, feedingLogs: [], medications: [med], medicationLogs: [] } as never,
  new Date("2026-03-08T11:00:00Z"), {}) as { kind?: string; time?: Date }[];
const doseRow = rows.find((r) => r.kind === "medication") ?? rows[0];
check(`Today list: 2:30 AM LA dose on Mar 8 is 3:00 AM PDT (got ${doseRow?.time?.toISOString?.()})`, doseRow?.time?.getTime() === Date.parse("2026-03-08T10:00:00Z"));

// The rule itself, against Foundation (date(bySettingHour:) / date(from:) / startOfDay)
const at = (y: number, m: number, d: number, h: number, mi: number, tz: string, gap?: "start" | "shift") => dateIn(y, m - 1, d, h, mi, tz, gap).toISOString();
check("LA Mar 8 2:30 AM on the day: 3:00 AM PDT", at(2026, 3, 8, 2, 30, LA) === "2026-03-08T10:00:00.000Z");
check("LA Mar 8 2:30 AM moved (date(from:)): 3:30 AM PDT", at(2026, 3, 8, 2, 30, LA, "shift") === "2026-03-08T10:30:00.000Z");
check("LA Nov 1 1:30 AM: the earlier (PDT)", at(2026, 11, 1, 1, 30, LA) === "2026-11-01T08:30:00.000Z");
check("London Oct 25 1:30 AM: the earlier (BST)", at(2026, 10, 25, 1, 30, "Europe/London") === "2026-10-25T00:30:00.000Z");
check("Auckland Apr 5 2:30 AM: the earlier (NZDT)", at(2026, 4, 5, 2, 30, "Pacific/Auckland") === "2026-04-04T13:30:00.000Z");
check("Santiago Sep 6 0:30 AM on the day: 1:00 AM", at(2026, 9, 6, 0, 30, "America/Santiago") === "2026-09-06T04:00:00.000Z");
check("Santiago Sep 6 starts at 1:00 AM (startOfDay)", startOfDay(new Date("2026-09-06T12:00:00Z"), "America/Santiago").toISOString() === "2026-09-06T04:00:00.000Z");
check("Beirut Mar 29 starts at 1:00 AM (startOfDay)", startOfDay(new Date("2026-03-29T12:00:00Z"), "Asia/Beirut").toISOString() === "2026-03-28T22:00:00.000Z");
check("Beirut Oct 24 11:30 PM (twice): the earlier", at(2026, 10, 24, 23, 30, "Asia/Beirut") === "2026-10-24T20:30:00.000Z");
check("plain day unchanged: NY Jun 15 8:00 AM", at(2026, 6, 15, 8, 0, "America/New_York") === "2026-06-15T12:00:00.000Z");
// A weekly reminder at 2:30 AM: date(byAdding:) reads it with the offset before the change
check("weekly 2:30 AM reminder lands Mar 8 3:30 AM PDT (date(byAdding:))",
  nextOccurrence(new Date("2026-03-01T10:30:00Z"), 7, new Date("2026-03-02T00:00:00Z"), LA).toISOString() === "2026-03-08T10:30:00.000Z");
check("link day at midnight in Santiago on Sep 6: 1:00 AM", dayAt("2026-09-06", 0, 0, "America/Santiago")?.toISOString() === "2026-09-06T04:00:00.000Z");
console.log(`\n${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
