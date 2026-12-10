// The sitter link's "Give it now" card (app/s/doseCard.ts; Fresh list 67 #4-#5): shown and red by the
// late moment the server sends (its port of the app's LateRule), never by the dose time alone.
// Also reads the cases the app and the server run (PetBindr tests/late-rule-cases.json): what each
// expects the server to send, drawn here. Run: node scripts/sitter-dose-card-test.mts
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { doseCard, earlyDose } from "../app/s/doseCard.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const t = (hhmm: string) => Date.parse(`2026-12-08T${hhmm}:00Z`);
const iso = (hhmm: string) => new Date(t(hhmm)).toISOString();

// Review fl66 O3b-1: 2 PM missed, handed to 8 PM, 2 PM put back at 2:55. The server sends 2 PM not
// late and 8 PM late from 2 PM; /s showed 2 PM Overdue and 8 PM not
const twoPm = doseCard({ due: iso("14:00"), lateAt: null, lateSince: iso("14:00") }, false, t("15:00"));
check("O3b-1 2 PM, not late that day: no card (it read Overdue)", !twoPm.giveNow && !twoPm.overdue);
const eightPm = doseCard({ due: iso("20:00"), lateAt: iso("14:00"), lateSince: iso("14:00") }, false, t("15:00"));
check("O3b-1 8 PM, late from 2 PM: Overdue since 2 PM", eightPm.giveNow && eightPm.overdue && eightPm.since === t("14:00"));
check("... given: no card", !doseCard({ due: iso("20:00"), lateAt: iso("14:00"), lateSince: iso("14:00") }, true, t("15:00")).giveNow);
// The lead time and the 5 minutes before red, as the app's card
const eight = { due: iso("08:00"), lateAt: iso("08:00"), lateSince: iso("08:00") };
check("30 minutes before: the card, not red", doseCard(eight, false, t("07:30")).giveNow && !doseCard(eight, false, t("07:30")).overdue);
check("31 minutes before: no card", !doseCard(eight, false, t("07:29")).giveNow);
check("4 minutes late: not red yet; 6 minutes: red", !doseCard(eight, false, t("08:04")).overdue && doseCard(eight, false, t("08:06")).overdue);
// A longer missed-dose window: the card at its time, red only after the window
const window = { due: iso("08:00"), lateAt: iso("09:00"), lateSince: iso("08:00") };
check("a 60-minute window: card at 8:30, not red", doseCard(window, false, t("08:30")).giveNow && !doseCard(window, false, t("08:30")).overdue);
check("... red at 9:06", doseCard(window, false, t("09:06")).overdue);
// Moved after it was missed to a time still ahead: the card from the old time
const moved = { due: iso("14:00"), lateAt: iso("08:00"), lateSince: iso("08:00") };
check("8:00 missed, moved to 2 PM: red at 10:00, since 8:00", doseCard(moved, false, t("10:00")).overdue && doseCard(moved, false, t("10:00")).since === t("08:00"));
// A server from before list 67 sends neither field: read as before (late at its time)
const old = doseCard({ due: iso("08:00") }, false, t("09:00"));
check("an older server's payload: Overdue at its time, as before", old.giveNow && old.overdue && old.since === t("08:00"));

// List 67 O5, review i-2: Done on a dose Overdue from its old time didn't warn "not now"
const movedCard = doseCard(moved, false, t("10:10"));
check("8:00 missed, moved to 2 PM, Done at 10:10: Overdue, no early warning", movedCard.overdue && !earlyDose(moved, movedCard, t("10:10")));
const ahead = { due: iso("14:00"), lateAt: iso("14:00"), lateSince: iso("14:00") };
check("2 PM not missed, Done at 10:10: the early warning, as before", earlyDose(ahead, doseCard(ahead, false, t("10:10")), t("10:10")));
check("... at 12:30 (90 minutes ahead): none", !earlyDose(ahead, doseCard(ahead, false, t("12:30")), t("12:30")));
const notLate = { due: iso("20:00"), lateAt: null, lateSince: iso("20:00") };
check("a time added after it passed, 10 hours ahead: the early warning", earlyDose(notLate, doseCard(notLate, false, t("10:00")), t("10:00")));

// The shared cases: what the server is to send for each dose, drawn as the app draws its card
const here = dirname(fileURLToPath(import.meta.url));
const file = [process.env.LATE_RULE_CASES, join(process.cwd(), "tests/late-rule-cases.json"),
  join(here, "../../PetBindr/tests/late-rule-cases.json"), join(here, "../../../../PetBindr/tests/late-rule-cases.json")]
  .find((f) => f && existsSync(f));
if (!file) {
  check("shared late-rule cases found (set LATE_RULE_CASES to PetBindr/tests/late-rule-cases.json)", false);
} else {
  type Late = { late: string; since: string } | null;
  const { zone, cases } = JSON.parse(readFileSync(file, "utf8")) as { zone: string; cases: { name: string; zone?: string; now: string; expect: Record<string, Late> }[] };
  // Wall-clock "yyyy-MM-dd HH:mm" in a zone, to an instant (no case sits in a clock change)
  const at = (text: string, tz: string) => {
    const guess = Date.parse(text.replace(" ", "T") + ":00Z");
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(guess).map((x) => [x.type, x.value]));
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    return guess - (shown - guess);
  };
  for (const c of cases) {
    const tz = c.zone || zone, now = at(c.now, tz);
    const good = Object.entries(c.expect).every(([key, want]) => {
      const due = new Date(at(`${c.now.slice(0, 10)} ${key.slice(0, 2)}:${key.slice(2)}`, tz)).toISOString();
      const card = doseCard({ due, lateAt: want ? new Date(at(want.late, tz)).toISOString() : null, lateSince: new Date(at(want ? want.since : c.now, tz)).toISOString() }, false, now);
      if (!want) return !card.giveNow && !card.overdue;
      const late = at(want.late, tz), since = at(want.since, tz);
      return card.since === since && card.giveNow === (since - 30 * 60_000 <= now) && card.overdue === (card.giveNow && late < now - 5 * 60_000);
    });
    check(`shared case: ${c.name}`, good);
  }
  check("shared cases read", cases.length >= 25);
}

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
