// The website's side of the rules it copies from the app (list 76 #11): reads PetBindr's
// tests/today-rule-cases.json, tests/care-rule-cases.json and tests/undo-rule-cases.json, which
// the app's scripts/rule-cases-test.swift reads too, so today.ts, care.ts and undo.ts can't drift
// from the app. A case with `differs` is a known disagreement: this checks the site's answer there
// and prints the finding. RULE_CASES_DIR: the folder with the case files (else found next to this repo).
// Run: node scripts/rule-cases-test.mts
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { shouldGiveOn, mealServedOn, repeatSummary, doseLogId, mayChangeDose, dateIn, tasksFor, type MealRepeat } from "../app/app/today.ts";
import { frequencyOf, timesPerDay } from "../app/app/care.ts";
import { loggedBy, keptBySomeoneElse } from "../app/app/undo.ts";

let ok = 0, bad = 0, known = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

const here = dirname(fileURLToPath(import.meta.url));
const dir = [process.env.RULE_CASES_DIR, join(process.cwd(), "tests"), join(here, "../../PetBindr/tests"), join(here, "../../../../../PetBindr/tests")]
  .find((d) => d && existsSync(join(d, "today-rule-cases.json")));
type Case = { name: string; expect?: unknown; differs?: { app: unknown; web: unknown; finding: string } } & Record<string, unknown>;
type File = Record<string, unknown>;
const load = (name: string): File => (dir ? JSON.parse(readFileSync(join(dir, name), "utf8")) : {});
const cases = (file: File, key: string): Case[] => {
  const list = (file[key] as Case[] | undefined) || [];
  check(`${key}: has cases`, list.length > 0);
  return list;
};
/** The case's expected answer for the site (`differs.web` when the two disagree) */
const want = (c: Case): unknown => {
  if (c.differs) { known++; console.log(`KNOWN ${c.name}: ${c.differs.finding}`); return c.differs.web; }
  return c.expect;
};
const same = (got: unknown, expected: unknown) => (got ?? null) === (expected ?? null);

if (!dir) {
  // CI has no app checkout: skip. The app's tests/run-all.sh runs this with the cases folder present.
  console.log("skipped: app tests folder not found (set RULE_CASES_DIR to PetBindr/tests)");
  // tests/run-all.sh sets PETBINDR_REQUIRE_CASES: there a miss is a failure, never a silent pass (review fl88 B-1)
  if (process.env.PETBINDR_REQUIRE_CASES) { console.log("WRONG app tests folder not found but PETBINDR_REQUIRE_CASES is set"); process.exit(1); }
  process.exit(0);
} else {
  // --- today.ts ---
  const today = load("today-rule-cases.json");
  const zone = String(today.zone);
  const wall = (day: string, time: string) => {
    const [y, m, d] = day.split("-").map(Number), [h, mi] = time.split(":").map(Number);
    return dateIn(y, m - 1, d, h, mi, zone);
  };
  for (const c of cases(today, "isDue")) {
    const med = { id: "m", frequency: c.frequency as string, startDate: wall(c.start as string, (c.startTime as string) || "07:00"),
      endDate: c.end ? wall(c.end as string, (c.endTime as string) || "07:00") : undefined, isActive: c.active === undefined ? true : c.active as boolean };
    check(`isDue: ${c.name}`, same(shouldGiveOn(med, wall(c.day as string, (c.dayTime as string) || "09:00"), zone), want(c)));
  }
  for (const c of cases(today, "mealServed")) {
    check(`mealServed: ${c.name}`, same(mealServedOn(c.repeat as MealRepeat, wall(c.day as string, (c.dayTime as string) || "09:00"), zone), want(c)));
  }
  for (const c of cases(today, "repeatSummary")) check(`repeatSummary: ${c.name}`, same(repeatSummary(c.repeat as MealRepeat), want(c)));
  // D41: Today's meal titles, numbered among that day's meals only (as the app and the server)
  for (const c of cases(today, "mealTitles")) {
    const meals = c.meals as { id: string; time: string; repeat?: MealRepeat }[];
    const feeding = { feedingInfo: {}, scheduleItems: meals.map((m) => ({ id: m.id, time: { toDate: () => wall("2026-01-01", m.time) }, portion: "1 cup" })),
      mealDays: Object.fromEntries(meals.filter((m) => m.repeat).map((m) => [m.id, m.repeat])) };
    const got = Object.fromEntries(tasksFor({ petId: "rex", petName: "Rex", timeZone: zone, feeding, feedingLogs: [], medications: [], medicationLogs: [] } as never,
      wall(c.day as string, "09:00"), {}).filter((t) => t.kind === "feeding").map((t) => [t.itemId, t.title]));
    const sorted = (o: unknown) => JSON.stringify(Object.entries((o || {}) as Record<string, string>).sort());
    check(`mealTitles: ${c.name}`, sorted(got) === sorted(want(c)));
  }
  for (const c of cases(today, "doseLogId")) check(`doseLogId: ${c.name}`, same(doseLogId(c.scheduleId as string, new Date(c.at as string)), want(c)));

  // --- care.ts ---
  const care = load("care-rule-cases.json");
  for (const c of cases(care, "frequencyOf")) check(`frequencyOf: ${c.name}`, same(frequencyOf(c.text), want(c)));
  for (const c of cases(care, "timesPerDay")) check(`timesPerDay: ${c.name}`, same(timesPerDay(c.frequency as string), want(c)));

  // --- undo.ts (and today.ts mayChangeDose) ---
  const undo = load("undo-rule-cases.json");
  type Log = Record<string, unknown> | null;
  for (const c of cases(undo, "loggedBy")) check(`loggedBy: ${c.name}`, same(loggedBy(c.log as Log, c.kind === "meal"), want(c)));
  for (const c of cases(undo, "keptBySomeoneElse")) {
    check(`keptBySomeoneElse: ${c.name}`, same(keptBySomeoneElse(c.log as Log, c.kind === "meal", c.uid as string), want(c)));
  }
  for (const c of cases(undo, "mayChangeDose")) {
    check(`mayChangeDose: ${c.name}`, same(mayChangeDose({ byUserId: c.loggedBy as string }, c.uid as string, c.ownsPet as boolean), want(c)));
  }
}

console.log(`${ok} ok, ${bad} wrong, ${known} known differences (listed above as KNOWN)`);
process.exit(bad === 0 ? 0 : 1);
