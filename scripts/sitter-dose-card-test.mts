// The sitter link's "Give it now" card (app/s/doseCard.ts; Fresh list 67 #4-#5): shown and red by the
// late moment the server sends (its port of the app's LateRule), never by the dose time alone.
// Also reads the cases the app and the server run (PetBindr tests/late-rule-cases.json): what each
// expects the server to send, drawn here and held to the card written out below for it. Run: node scripts/sitter-dose-card-test.mts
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

// The shared cases: what the server is to send for each dose, and the card drawn from it
const here = dirname(fileURLToPath(import.meta.url));
const file = [process.env.LATE_RULE_CASES, join(process.cwd(), "tests/late-rule-cases.json"),
  join(here, "../../PetBindr/tests/late-rule-cases.json"), join(here, "../../../../PetBindr/tests/late-rule-cases.json")]
  .find((f) => f && existsSync(f));
if (!file) {
  check("shared late-rule cases found (set LATE_RULE_CASES to PetBindr/tests/late-rule-cases.json)", false);
} else {
  type Late = { late: string; since: string } | null;
  const { zone, cases } = JSON.parse(readFileSync(file, "utf8")) as { zone: string; cases: { name: string; zone?: string; now: string; expect: Record<string, Late> }[] };
  // Wall-clock "yyyy-MM-dd HH:mm" in a zone, to an instant (read twice: the first guess can fall
  // on the other side of a clock change; no case names an hour that is skipped or comes twice)
  const at = (text: string, tz: string) => {
    const guess = Date.parse(text.replace(" ", "T") + ":00Z");
    const offset = (ms: number) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        .formatToParts(ms).map((x) => [x.type, x.value]));
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms;
    };
    return guess - offset(guess - offset(guess));
  };
  // What the card shows for each dose of each case at the case's `now`, written out by hand (Fresh list 68
  // #3, review fl67 i-5: worked out with doseCard's own formula it couldn't catch a drift). "-": no card;
  // "card HH:mm": shown, not red; "red HH:mm": Overdue; the time is the one the card names. A new
  // shared case needs its line here.
  const shows: Record<string, Record<string, string>> = {
    "no stamps, nothing stored about when it was added: late at its time": { "0800": "red 08:00", "2000": "-" },
    "medication added at 10 AM: 8:00 not late that day, 8 PM late at its time": { "0800": "-", "2000": "-" },
    "medication added last night: late today": { "0800": "red 08:00" },
    "a 1 PM time added at 2 PM: not late that day; the other time is (review fl66 O3b-1)": { "0800": "red 08:00", "1300": "-" },
    "a time added at 7 AM for 8 AM: late at 8": { "0800": "red 08:00" },
    "a time added last night after its time: late today at its time": { "0800": "red 08:00" },
    "a stamp 10 minutes ahead of this clock says nothing: late": { "0800": "red 08:00" },
    "a stamp a minute ahead (another phone's clock) counts: not late": { "0800": "-" },
    "a bare stamp (list 59's shape) is no stamp: late": { "0800": "red 08:00" },
    "8:00 missed, moved at 10:00 to 2 PM: late from 8:00 (fl59 #20)": { "1400": "red 08:00" },
    "... with a 60-minute missed window: late 60 minutes after 8:00": { "1400": "red 08:00" },
    "8:00 missed, moved at 10:00 to 8:30: late from 8:00": { "0830": "red 08:00" },
    "a missed window shorter than the standard 30 minutes: late at its time": { "0800": "red 08:00" },
    "a 4-hour missed window: late 4 hours after its time": { "0800": "card 08:00" },
    "8 PM moved in advance at 10 AM to 9 AM: excused until 8 PM, late from then (fl60 #24)": { "0900": "-" },
    "8 PM moved in advance at 10 AM to 9 PM: late at 9 PM": { "2100": "-" },
    "8:00 given, then moved at 10:00 to 9 PM: judged at 9 PM, not a miss (fl60 #1)": { "2100": "-" },
    "8:00 given, then moved at 10:00 to 9:00: not late that day": { "0900": "-" },
    "review fl66 O3b-1: 2 PM missed, handed to 8 PM and put back at 2:55: 2 PM not late, 8 PM late from 2 PM": { "1400": "-", "2000": "red 14:00" },
    "turned back on at 10 PM: every time excused that day": { "0800": "-", "2000": "-" },
    "fl61 #7: 7:00 missed, moved at 8:30 to 9:00, given at 9:00, moved at 10:00 to 3 PM: judged at 3 PM": { "1500": "-" },
    "... not given at 9:00: late from 7:00": { "1500": "red 07:00" },
    "... yesterday's log at 9:00 doesn't count": { "1500": "red 07:00" },
    "fl63 O5 #1: 1:00 given and moved to 2:00, 2:00 removed, 4:00 moved to 4:30 and on to 8:30: the 1:00 log is no row's, 8:30 late from 4:00": { "0830": "red 04:00" },
    "... given at 4:30 (a time it had in between): handled, judged at 8:30": { "0830": "-" },
    "another zone: keys and days on the pet's clock (Tokyo)": { "0800": "red 08:00", "1300": "-" },
    "medication added at 9, its 8:00 moved at 10 to 8:30: the old time was never owed, not late": { "0830": "-" },
    "fl61 #8: 8:00 moved at 10:00 to 9 PM, 8:45 listed, a log at 8:30 is 8:45's: 9 PM late from 8:00": { "0845": "red 08:45", "2100": "red 08:00" },
    "... a log at 8:05 is 8:00's: 9 PM judged at 9 PM": { "0845": "red 08:45", "2100": "-" },
    "a move stamped by a phone running hours fast still names the missed old time (fl60 #13)": { "1400": "red 08:00" },
    "a move stamped tomorrow (a clock a day ahead) says nothing: late at its time": { "0800": "red 08:00" },
    "fl63 i-3 (list 67 #7): 9:00 put on yesterday after its time, moved ahead at 7:30 to 10:00 (no old time); 7:00 missed and removed at 9:30: 10:00 takes the miss and keeps its own old key (0900), so given at 9:00 the miss is handled": { "0830": "red 08:30", "1000": "card 10:00" },
    "fl63 i-3 (list 67 #7) ... not given: 10:00 is late from 7:00": { "0830": "red 08:30", "1000": "red 07:00" },
    "fl67 i-4: a time stamp whose `at` is stored as a string (a hand edit) is no stamp for any reader: 8:00, stamped 10 AM, is late at its time": { "0800": "red 08:00", "2000": "-" },
    "fl63 i-5: a removal note's malformed old key (\"0960\", not HHmm) stops the chain as no key does. 7:00 missed, moved to 9:00; another dose given at 10:00, moved at 10:30 to 11:00 and taken off at 10:45; 9:00 moved at 11:00 to 3 PM: 0960 (it rolled over to 10:00) is no time 3 PM had, so the 10:00 log is the other dose's and 3 PM is late from 7:00": { "1500": "red 07:00" },
    "fl59 #10: the day the clocks go back (25 hours): 12:15 AM put on at 11:50 PM is not late that day (24 hours and 35 minutes: it read late)": { "0015": "-", "2000": "red 20:00" },
    "fl59 #10: the day the clocks go forward (23 hours): the same, and 8:00 put on at 7:00 is late at 8:00": { "0015": "-", "0800": "red 08:00" },
  };
  const wall = (ms: number, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(ms);
  for (const c of cases) {
    const tz = c.zone || zone, now = at(c.now, tz);
    const got = Object.fromEntries(Object.entries(c.expect).map(([key, want]) => {
      const due = new Date(at(`${c.now.slice(0, 10)} ${key.slice(0, 2)}:${key.slice(2)}`, tz)).toISOString();
      // The payload the server is to send for this dose (its own test holds it to the case)
      const card = doseCard({ due, lateAt: want ? new Date(at(want.late, tz)).toISOString() : null, lateSince: new Date(at(want ? want.since : c.now, tz)).toISOString() }, false, now);
      return [key, card.giveNow ? `${card.overdue ? "red" : "card"} ${wall(card.since, tz)}` : card.overdue ? "red without a card" : "-"];
    }));
    const sorted = (o: Record<string, string>) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
    const want = shows[c.name];
    check(`shared case: ${c.name}`, !!want && sorted(got) === sorted(want));
    if (!want || sorted(got) !== sorted(want)) console.log("      got", sorted(got), want ? `want ${sorted(want)}` : "(no line in `shows` for this case)");
  }
  check("shared cases read", cases.length >= 25);
}

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
