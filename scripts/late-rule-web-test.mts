// Checks for the late rule in app/app/today.ts: "Overdue" on /app's Today by the app's late rule (list 75 #6).
// The shared dose cases (PetBindr tests/late-rule-cases.json, run by the app and the server too)
// go through Today's own row builder (tasksFor); then meals, and an ordinary day, the day the
// clocks go forward and the day they go back. A missed dose must never read as not late.
// Run: node scripts/late-rule-web-test.mts (LATE_RULE_CASES: the cases file, if not found)
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dateIn, flagsOverdue, tasksFor, type FeedingLog, type MedicationLog, type PetDay, type TodayTask } from "../app/app/today.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean, more = "") => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label, cond ? "" : more); };

/** Wall clock "yyyy-MM-dd HH:mm" in a zone, as the server's test reads the cases (zonedInstant, gap "start") */
const wall = (text: string, tz: string) => {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(text);
  if (!m) throw new Error(`can't read ${text}`);
  return dateIn(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], tz);
};
const day = (p: Partial<PetDay>): PetDay => ({ petId: "rex", petName: "Rex", feeding: null, feedingLogs: [], medications: [], medicationLogs: [], ...p });
const doses = (tasks: TodayTask[]) => tasks.filter((t) => t.kind === "medication");

// MARK: - The shared dose cases
const here = dirname(fileURLToPath(import.meta.url));
const file = [process.env.LATE_RULE_CASES, join(process.cwd(), "tests/late-rule-cases.json"),
  join(here, "../../PetBindr/tests/late-rule-cases.json"), join(here, "../../../../../PetBindr/tests/late-rule-cases.json")]
  .find((f) => f && existsSync(f));
if (!file) {
  // CI has no app checkout: skip. The app's tests/run-all.sh runs this with the cases file present.
  console.log("skipped: app tests folder not found (set LATE_RULE_CASES to PetBindr/tests/late-rule-cases.json)");
  // tests/run-all.sh sets PETBINDR_REQUIRE_CASES: there a miss is a failure, never a silent pass (review fl88 B-1)
  if (process.env.PETBINDR_REQUIRE_CASES) { console.log("WRONG app tests folder not found but PETBINDR_REQUIRE_CASES is set"); process.exit(1); }
  process.exit(0);
} else {
  type Stamp = string | { at: string; from?: string; fromKey?: string; as?: string };
  type Case = { name: string; zone?: string; now: string; times: string[]; createdAt?: string | null; startDate?: string; frequency?: string;
    missedAfterMinutes?: number; timesAdded?: Record<string, Stamp>; timesRemoved?: Record<string, Stamp>; logs?: string[];
    expect: Record<string, { late: string; since: string } | null> };
  const { zone: defaultZone, cases } = JSON.parse(readFileSync(file, "utf8")) as { zone: string; cases: Case[] };
  for (const c of cases) {
    const tz = c.zone || defaultZone;
    const at = (t: string) => wall(t, tz);
    const stamps = (map?: Record<string, Stamp>) => Object.fromEntries(Object.entries(map || {}).map(([k, v]) =>
      [k, typeof v === "string" ? at(v) : { at: v.as === "string" ? at(v.at).toISOString() : at(v.at), ...(v.from ? { from: at(v.from) } : {}), ...(v.fromKey ? { fromKey: v.fromKey } : {}) }]));
    const med = {
      id: "med1", medicationName: "Apoquel", frequency: c.frequency || "Daily", startDate: at(c.startDate || "2026-12-01 00:00"), isActive: true,
      scheduledTimes: c.times.map((k) => at(`2026-12-01 ${k.slice(0, 2)}:${k.slice(2)}`)),
      ...(c.createdAt === null ? {} : { createdAt: at(c.createdAt || "2026-12-01 07:00") }),
      ...(c.missedAfterMinutes ? { missedAfterMinutes: c.missedAfterMinutes } : {}),
      timesAdded: stamps(c.timesAdded), timesRemoved: stamps(c.timesRemoved),
    };
    const now = at(c.now);
    const logs: MedicationLog[] = (c.logs || []).map((t, i) => ({ id: `log${i}`, scheduleId: "med1", scheduledTime: at(t), actualTime: at(t), ownerId: "u" }));
    const rows = doses(tasksFor(day({ timeZone: tz, medications: [med], medicationLogs: logs }), now, {}));
    const got: Record<string, { late: number; since: number } | null> = {};
    for (const r of rows) {
      const key = c.times.find((k) => r.time.getTime() === at(`${c.now.slice(0, 10)} ${k.slice(0, 2)}:${k.slice(2)}`).getTime()) || `?${r.time.toISOString()}`;
      got[key] = r.lateAt ? { late: r.lateAt.getTime(), since: r.lateSince!.getTime() } : null;
    }
    const want = Object.fromEntries(Object.entries(c.expect).map(([k, v]) => [k, v ? { late: at(v.late).getTime(), since: at(v.since).getTime() } : null]));
    const show = (o: typeof got) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && { late: new Date(v.late).toISOString(), since: new Date(v.since).toISOString() }])));
    const sorted = (o: typeof got) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
    check(`shared: ${c.name}`, sorted(got) === sorted(want), `\n      got  ${show(got)}\n      want ${show(want)}`);
  }
}

// MARK: - Doses on an ordinary day and the two days the clocks change (Los Angeles)
const LA = "America/Los_Angeles";
const dose = (times: string[], created: Date, extra = {}) => ({
  id: "med1", medicationName: "Apoquel", frequency: "Daily", isActive: true, startDate: wall("2026-01-01 00:00", LA), createdAt: created,
  scheduledTimes: times.map((k) => wall(`2026-01-01 ${k}`, LA)), ...extra,
});
const rowAt = (rows: TodayTask[], text: string) => rows.find((r) => r.time.getTime() === wall(text, LA).getTime());
const isLate = (r: TodayTask | undefined, now: Date) => !!r && !r.done && !!r.lateAt && r.lateAt.getTime() <= now.getTime();
for (const [name, date] of [["ordinary day", "2026-03-18"], ["clocks forward", "2026-03-08"], ["clocks back", "2026-11-01"]] as const) {
  const created = wall("2026-01-01 07:00", LA);
  const med = dose(["01:30", "08:00", "20:00"], created);
  const at9 = wall(`${date} 09:00`, LA);
  const rows = doses(tasksFor(day({ timeZone: LA, medications: [med] }), at9, {}));
  check(`${name}: three doses listed`, rows.length === 3, JSON.stringify(rows.map((r) => r.time.toISOString())));
  check(`${name}: 8:00 AM not given, 9:00 AM: Overdue since 8:00 AM`, isLate(rowAt(rows, `${date} 08:00`), at9) && rowAt(rows, `${date} 08:00`)!.lateSince!.getTime() === wall(`${date} 08:00`, LA).getTime());
  check(`${name}: 8 PM not yet late at 9:00 AM`, !isLate(rowAt(rows, `${date} 20:00`), at9));
  // 1:30 AM: skipped the day the clocks go forward (read as 3:00 AM, the app's bySettingHour), twice the day they go back
  const early = rows.find((r) => r.time.getTime() < wall(`${date} 06:00`, LA).getTime());
  check(`${name}: the 1:30 AM dose (${early && new Date(early.time).toISOString()}) is late by 9:00 AM`, isLate(early, at9));
  const given: MedicationLog = { id: "g", scheduleId: "med1", scheduledTime: wall(`${date} 08:00`, LA), actualTime: wall(`${date} 08:05`, LA), ownerId: "u" };
  const after = doses(tasksFor(day({ timeZone: LA, medications: [med], medicationLogs: [given] }), at9, {}));
  check(`${name}: given at 8:05: done, not Overdue`, !isLate(rowAt(after, `${date} 08:00`), at9) && !!rowAt(after, `${date} 08:00`)!.done);
  // Added today at 8:30 AM: its 8:00 AM wasn't missed; 8 PM still counts
  const fresh = doses(tasksFor(day({ timeZone: LA, medications: [dose(["08:00", "20:00"], wall(`${date} 08:30`, LA))] }), wall(`${date} 21:00`, LA), {}));
  check(`${name}: medication added at 8:30 AM: 8:00 AM not late that day, 8 PM late at 9 PM`,
    rowAt(fresh, `${date} 08:00`)!.lateAt === null && isLate(rowAt(fresh, `${date} 20:00`), wall(`${date} 21:00`, LA)));
  // A 30-minute window: late at its time; a 60-minute window: late an hour after
  const windowed = doses(tasksFor(day({ timeZone: LA, medications: [dose(["08:00"], created, { missedAfterMinutes: 60 })] }), wall(`${date} 08:30`, LA), {}));
  check(`${name}: a 60-minute missed window: not late at 8:30, late at 9:00`,
    rowAt(windowed, `${date} 08:00`)!.lateAt!.getTime() === wall(`${date} 09:00`, LA).getTime());
}
// The night the clocks go back, 1:30 AM comes twice: the dose is the first one, and it's late by the second
{
  const med = dose(["01:30"], wall("2026-01-01 07:00", LA));
  const second = new Date(wall("2026-11-01 01:30", LA).getTime() + 3600e3 + 10 * 60e3); // 1:40 AM PST
  const r = doses(tasksFor(day({ timeZone: LA, medications: [med] }), second, {}))[0];
  check("clocks back: 1:30 AM PDT dose, at 1:40 AM PST it's Overdue", isLate(r, second) && r.time.getTime() === wall("2026-11-01 01:30", LA).getTime());
}

// MARK: - Meals (the app's FeedingScheduleItem.lateStamps)
const feeding = (time: string, extra: Record<string, unknown> = {}) => ({
  scheduleItems: [{ id: "bk", time: wall(`2026-01-01 ${time}`, LA), portion: "1 cup" }], ...extra,
});
const meal = (f: ReturnType<typeof feeding>, now: Date, logs: FeedingLog[] = []) =>
  tasksFor(day({ timeZone: LA, feeding: f as PetDay["feeding"], feedingLogs: logs }), now, {}).find((t) => t.kind === "feeding")!;
for (const [name, date] of [["ordinary day", "2026-03-18"], ["clocks forward", "2026-03-08"], ["clocks back", "2026-11-01"]] as const) {
  const at = (t: string) => wall(`${date} ${t}`, LA);
  const yesterday = (t: string) => new Date(at(t).getTime() - 86400e3 + (name === "clocks forward" ? 3600e3 : name === "clocks back" ? -3600e3 : 0));
  check(`${name}: breakfast 8:00 not fed, 9:00: Overdue`, isLate(meal(feeding("08:00"), at("09:00")), at("09:00")));
  check(`${name}: ... at 7:59 not yet`, !isLate(meal(feeding("08:00"), at("07:59")), at("07:59")));
  const fed: FeedingLog = { id: `bk_${date}`, scheduleItemId: "bk", date: at("12:00"), completedAt: at("08:10"), completedBy: "u", completedByName: "Jo", mealTime: "08:00" };
  check(`${name}: fed at 8:10: done, not Overdue`, !isLate(meal(feeding("08:00"), at("09:00"), [fed]), at("09:00")));
  check(`${name}: meal added at 8:30 for 8:00: not late that day`, meal(feeding("08:00", { mealAdded: { bk: at("08:30") } }), at("09:00")).lateAt === null);
  check(`${name}: meal added yesterday 8:30 PM: late today`, isLate(meal(feeding("08:00", { mealAdded: { bk: yesterday("20:30") } }), at("09:00")), at("09:00")));
  // Moved at 10:00 from 9:00 (missed) to 8:00 PM: late from 9:00, named so
  const moved = meal(feeding("20:00", { mealMoves: { bk: { at: at("10:00"), time: "20:00", from: at("09:00") } } }), at("10:30"));
  check(`${name}: 9:00 missed, moved at 10:00 to 8 PM: Overdue since 9:00`, isLate(moved, at("10:30")) && moved.lateAt!.getTime() === at("09:00").getTime() && moved.lateSince!.getTime() === at("09:00").getTime());
  // Moved at 7:00 from 9:00 to 8:00, both still ahead: judged at its new time, late at 8:00
  const ahead = meal(feeding("08:00", { mealMoves: { bk: { at: at("07:00"), time: "08:00", from: at("09:00") } } }), at("08:30"));
  check(`${name}: moved in advance at 7:00 from 9:00 to 8:00: late at 8:00`, isLate(ahead, at("08:30")) && ahead.lateAt!.getTime() === at("08:00").getTime());
  // Moved at 10:00 to 8:00 with no old time saved: says nothing, late (never hidden)
  const noFrom = meal(feeding("08:00", { mealMoves: { bk: { at: at("10:00"), time: "08:00" } } }), at("10:30"));
  check(`${name}: a move saved without its old time: late`, isLate(noFrom, at("10:30")));
  // Moved at 10:00 from 11:00 (ahead) to 8:00 (already past): late from 11:00
  const past = meal(feeding("08:00", { mealMoves: { bk: { at: at("10:00"), time: "08:00", from: at("11:00") } } }), at("10:30"));
  check(`${name}: moved at 10:00 from 11:00 to 8:00: late from 11:00`, !isLate(past, at("10:30")) && past.lateAt!.getTime() === at("11:00").getTime());
  // A stamp far ahead of this clock (a phone set a day ahead) says nothing: late
  check(`${name}: meal "added" tomorrow by a clock a day ahead: late`, isLate(meal(feeding("08:00", { mealAdded: { bk: new Date(at("09:00").getTime() + 86400e3) } }), at("09:00")), at("09:00")));
  // Fed at 7:02, then moved to 8:00: fed before it moved, not Overdue (review fl34 #1)
  const early: FeedingLog = { id: `bk_${date}`, scheduleItemId: "bk", date: at("12:00"), completedAt: at("07:02"), completedBy: "u", completedByName: "Jo", mealTime: "07:00" };
  const beforeMove = meal(feeding("08:00", { mealMoves: { bk: { at: at("07:30"), time: "08:00", from: at("07:00") } } }), at("09:00"), [early]);
  check(`${name}: fed at 7:02 before it moved to 8:00: not Overdue`, !beforeMove.done && !!beforeMove.fedBeforeMove && !isLate(beforeMove, at("09:00")));
}

// MARK: - The owner's setting
check("setting on by default", flagsOverdue({}, "rex", true) && flagsOverdue(null, "rex", true));
check("turned off: not for owned pets", !flagsOverdue({ showOverdueReminders: false }, "rex", true));
check("turned off but this pet tracked: flagged", flagsOverdue({ showOverdueReminders: false, overdueReminderPetIds: ["rex"] }, "rex", true));
check("a pet one doesn't own (co-owner, sitter): always", flagsOverdue({ showOverdueReminders: false }, "rex", false));

console.log(`${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
