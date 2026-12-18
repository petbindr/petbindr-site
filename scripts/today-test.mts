// Checks for app/app/today.ts (web Today list and check-offs). Run: node scripts/today-test.mts
import { shouldGiveOn, tasksFor, feedingLogDoc, mealServedOn, repeatSummary, logsForSlot, doseLinks, mayChangeDose, doseChangeFields, fmtDueDay, isPastDue, numberedMealNames, countsToward, birthdayAt, dayInput, withShareZone } from "../app/app/today.ts";
import { wholeYears } from "../app/app/species.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const ts = (date: Date) => ({ toDate: () => date });

// A tap at 12:01 AM on last night's Dinner row: dated last night, not today
const lastDinner = new Date(2026, 10, 11, 18, 0);
const tap = new Date(2026, 10, 12, 0, 1);
const log = feedingLogDoc("rex", "pm", "u1", "Priya", tap, "all", lastDinner);
check("row's day used for the log date", (log.data.date as Date).getDate() === 11);
check("and for its ID", log.id.includes("2026-11-11"));
check("completedAt is the tap", log.data.completedAt === tap);
check("day stored at local noon (reads the same day in other time zones)", (log.data.date as Date).getHours() === 12);
check("without a row time: the tap's day", (feedingLogDoc("rex", "pm", "u1", "Priya", tap, "all").data.date as Date).getDate() === 12);

// Skipped and not-yet-sent doses
const now = new Date(2026, 10, 12, 9, 0);
const med = { id: "m1", medicationName: "Insulin", dosage: "2 units", frequency: "Daily", isActive: true,
  scheduledTimes: [ts(new Date(2026, 0, 1, 8, 0))], startDate: ts(new Date(2026, 0, 1)) };
const day = (logs: object[]) => ({ petId: "rex", petName: "Rex", feeding: null, feedingLogs: [], medications: [med], medicationLogs: logs });
const skipped = tasksFor(day([{ id: "l1", scheduleId: "m1", scheduledTime: ts(new Date(2026, 10, 12, 8, 0)), actualTime: ts(new Date(2026, 10, 12, 8, 5)), ownerId: "u1", wasGiven: false }]) as never, now, { u1: "Ruth" });
check("skipped dose: done, marked skipped", !!skipped[0]?.done && skipped[0].done.skipped === true);
check("skipped dose with no change: named by who logged it", skipped[0]?.done?.by === "Ruth");
// An owner marked a sitter's dose "Didn't Give It" (hand-check 17: read "Skipped by Sam")
const ownerSkipped = tasksFor(day([{ id: "l3", scheduleId: "m1", scheduledTime: ts(new Date(2026, 10, 12, 8, 0)), actualTime: ts(new Date(2026, 10, 12, 8, 5)), ownerId: "sam", wasGiven: false, changedBy: "jordan", changedAt: ts(new Date(2026, 10, 12, 8, 40)) }]) as never, now, { sam: "Sam", jordan: "Jordan" });
check("changed dose: named by who changed it", ownerSkipped[0]?.done?.by === "Jordan");
check("skipped dose: at the time it was marked", ownerSkipped[0]?.done?.at.getMinutes() === 40);
check("still the sitter's log (who may change it)", ownerSkipped[0]?.done?.byUserId === "sam");
const given = tasksFor(day([{ id: "l2", scheduleId: "m1", scheduledTime: ts(new Date(2026, 10, 12, 8, 0)), actualTime: ts(new Date(2026, 10, 12, 8, 5)), ownerId: "u1", wasGiven: true, pending: true }]) as never, now, { u1: "Ruth" });
check("given dose: not skipped", given[0]?.done?.skipped === false);
check("unsent dose: pending", given[0]?.done?.pending === true);

// Meals that aren't every day (2026-11-20). Nov 12, 2026 is a Thursday (4)
const feedDay = { petId: "rex", petName: "Rex", feedingLogs: [], medications: [], medicationLogs: [], feeding: { scheduleItems: [
  { id: "daily", time: ts(new Date(2026, 0, 1, 8, 0)) },
  { id: "tth", time: ts(new Date(2026, 0, 1, 12, 0)) },
  { id: "mwf", time: ts(new Date(2026, 0, 1, 13, 0)) },
  { id: "alt", time: ts(new Date(2026, 0, 1, 18, 0)) },
  { id: "odd", time: ts(new Date(2026, 0, 1, 19, 0)) },
], mealDays: { tth: { weekdays: [2, 4] }, mwf: { weekdays: [1, 3, 5] }, alt: { every: 2, start: "2026-11-11" }, odd: { weekdays: "Thu" } } } };
const ids = tasksFor(feedDay as never, now, {}).map((t) => t.itemId);
check("daily meal listed", ids.includes("daily"));
check("meal on its chosen weekday listed", ids.includes("tth"));
check("meal on its day off left out (weekdays)", !ids.includes("mwf"));
check("meal on its day off left out (every 2 days)", !ids.includes("alt"));
check("unreadable rule = every day", ids.includes("odd"));
check("every 2 days: the next day is on", mealServedOn({ every: 2, start: "2026-11-11" }, new Date(2026, 10, 13, 9)));
check("every 7 days across the clock change", mealServedOn({ every: 7, start: "2026-10-30" }, new Date(2026, 10, 6, 23, 30)));
check("summary: Mon, Wed, Fri", repeatSummary({ weekdays: [5, 3, 1] }) === "Mon, Wed, Fri");
check("summary: every 2 days", repeatSummary({ every: 2, start: "2026-11-11" }) === "Every 2 days");
check("summary: every day", repeatSummary(undefined) === null);

// A dose given at 8 AM, then its time moved to 10 AM (2026-11-29 review #2): still given,
// like the app (MedicationLog.forSlot) and the server (logsForDoses)
{
  const at = (h: number, m = 0) => new Date(2026, 10, 12, h, m);
  const moved = { ...med, scheduledTimes: [ts(new Date(2026, 0, 1, 10, 0))] };
  const logs = [{ id: "g8", scheduleId: "m1", scheduledTime: ts(at(8)), actualTime: ts(at(8, 3)), ownerId: "u1", wasGiven: true }];
  const t = tasksFor({ ...day(logs), medications: [moved] } as never, at(11), { u1: "Ruth" });
  check("moved 8 AM -> 10 AM after giving: 10 AM done", t[0]?.done?.logId === "g8");
  // Twice a day 8 AM + 8 PM: the 8 AM log never marks 8 PM done
  const twice = { ...med, scheduledTimes: [ts(new Date(2026, 0, 1, 8, 0)), ts(new Date(2026, 0, 1, 20, 0))] };
  const t2 = tasksFor({ ...day(logs), medications: [twice] } as never, at(21), { u1: "Ruth" });
  check("8 AM given: 8 AM done", t2[0]?.done?.logId === "g8");
  check("8 AM given: 8 PM not done", t2[1]?.done === null);
  // Moved 8 -> 9 with an evening dose: the old log goes to the nearest (9 AM), not the evening
  const nine = { ...med, scheduledTimes: [ts(new Date(2026, 0, 1, 9, 0)), ts(new Date(2026, 0, 1, 20, 0))] };
  const t3 = tasksFor({ ...day(logs), medications: [nine] } as never, at(21), { u1: "Ruth" });
  check("moved 8 -> 9 AM: 9 AM done", t3[0]?.done?.logId === "g8");
  check("moved 8 -> 9 AM: 8 PM still open", t3[1]?.done === null);
  // More than 4 hours away: doesn't count
  const far = { ...med, scheduledTimes: [ts(new Date(2026, 0, 1, 13, 0))] };
  const t4 = tasksFor({ ...day(logs), medications: [far] } as never, at(14), { u1: "Ruth" });
  check("a log 5 hours from the only time: not done", t4[0]?.done === null);
  // Yesterday's late dose given this morning never fills today's slot
  const late = [{ id: "y", scheduleId: "m1", scheduledTime: ts(new Date(2026, 10, 11, 22, 0)), actualTime: ts(at(0, 30)), ownerId: "u1", wasGiven: true }];
  const mid = { ...med, scheduledTimes: [ts(new Date(2026, 0, 1, 1, 0))] };
  const t5 = tasksFor({ ...day(late), medications: [mid] } as never, at(2), { u1: "Ruth" });
  check("yesterday's 10 PM dose given at 12:30 AM: today's 1 AM not done", t5[0]?.done === null);
  // Fresh list 15 O5: today's 12 AM dose given at 11:55 PM last night is done
  // (the app and the server file a dose by its own day; web Today kept only
  // logs made today, so it read "not given")
  const early = [{ id: "e", scheduleId: "m1", scheduledTime: ts(at(0, 0)), actualTime: ts(new Date(2026, 10, 11, 23, 55)), ownerId: "u1", wasGiven: true }];
  const zero = { ...med, scheduledTimes: [ts(new Date(2026, 0, 1, 0, 0))] };
  const t6 = tasksFor({ ...day(early), medications: [zero] } as never, at(0, 20), { u1: "Ruth" });
  check("today's 12 AM dose given at 11:55 PM: done", t6[0]?.done?.logId === "e");
  // An exact match wins over a moved log, and the helper agrees with tasksFor
  const both = [...logs, { id: "g10", scheduleId: "m1", scheduledTime: ts(at(10)), actualTime: ts(at(10, 1)), ownerId: "u1", wasGiven: true }];
  check("exact hour match first", logsForSlot(at(10), [at(10)], both as never).map((l) => l.id).join() === "g10");
}

// Changing a logged dose (Fresh list 15 O4)
check("owner may change anyone's dose", mayChangeDose({ byUserId: "sam" }, "ruth", true));
check("sitter may change her own", mayChangeDose({ byUserId: "sam" }, "sam", false));
check("sitter may not change someone else's", !mayChangeDose({ byUserId: "ruth" }, "sam", false));
check("nothing logged: nothing to change", !mayChangeDose(null, "ruth", true));
check("no user id never matches an empty one", !mayChangeDose({ byUserId: "" }, "", false));
const skipFields = doseChangeFields(false, "sam", new Date(5000));
check("Didn't Give It: wasGiven false, time kept", skipFields.wasGiven === false && skipFields.changedBy === "sam" && !("actualTime" in skipFields));
const giveFields = doseChangeFields(true, "sam", new Date(5000)) as { actualTime?: Date };
check("Given After All: time given moves to now", giveFields.actualTime?.getTime() === 5000);

// A given dose's time moved on (list 62 O5): 8 AM missed, moved at 10 AM to 7 PM, given
// at 7 PM, then 7 PM moved at 7:30 PM to 11 PM: the 7 PM log is the 11 PM dose's, not 8 PM's
{
  const tz = "America/Los_Angeles";
  const z = (h: number, mi = 0) => new Date(Date.UTC(2026, 11, 8, h + 8, mi));
  const med = { timesAdded: { "2300": { at: ts(z(19, 30)), from: ts(z(8)) } },
    timesRemoved: { "0800": { at: ts(z(10)) }, "1900": { at: ts(z(19, 30)) } } };
  const given7 = [{ id: "g7", scheduleId: "m", scheduledTime: ts(z(19)), wasGiven: true }] as never;
  const slots = [z(20), z(23)], links = doseLinks(med, tz);
  check("moved on after it was given: 11 PM has the 7 PM log", logsForSlot(z(23), slots, given7, tz, links).length === 1);
  check("... and 8 PM doesn't", logsForSlot(z(20), slots, given7, tz, links).length === 0);
  check("... without links, the nearest (8 PM), as before", logsForSlot(z(20), slots, given7, tz).length === 1);
  const far = doseLinks({ timesAdded: { "2330": { at: ts(z(19, 30)), from: ts(z(8)) } }, timesRemoved: med.timesRemoved }, tz);
  check("D18 moved 4.5 hours: 11:30 PM has it, 8 PM doesn't", logsForSlot(z(20), [z(20), z(23, 30)], given7, tz, far).length === 0
    && logsForSlot(z(23, 30), [z(20), z(23, 30)], given7, tz, far).length === 1);
  const i2 = doseLinks({ timesAdded: { "2300": { at: ts(z(20, 45)), from: ts(z(8)) } },
    timesRemoved: { "0800": { at: ts(z(10)) }, "2030": { at: ts(z(20, 45)) } } }, tz);
  const given830 = [{ id: "g", scheduleId: "m", scheduledTime: ts(z(20, 30)), wasGiven: true }] as never;
  check("#i-2 the 8:30 PM log is 11 PM's: 8 PM not given", logsForSlot(z(23), slots, given830, tz, i2).length === 1
    && logsForSlot(z(20), slots, given830, tz, i2).length === 0);
  const i1 = doseLinks({ timesAdded: { "1100": { at: ts(z(9)), from: ts(z(8)) }, "1800": { at: ts(z(15)), from: ts(z(14)) } },
    timesRemoved: { "0800": { at: ts(z(9)) }, "1400": { at: ts(z(15)) } } }, tz);
  const given2 = [{ id: "g", scheduleId: "m", scheduledTime: ts(z(14)), wasGiven: true }] as never;
  check("#i-1 the 2 PM log is 6 PM's, not the missed 11 AM's", logsForSlot(z(18), [z(11), z(18)], given2, tz, i1).length === 1
    && logsForSlot(z(11), [z(11), z(18)], given2, tz, i1).length === 0);
  check("a bare stamp isn't read", doseLinks({ timesAdded: { "2300": ts(z(19, 30)) } }, tz)(z(23)).length === 0);
  // Fresh list 63 O1 (review fl62 #i-3's rest): 7 AM given; at 7:30 7 AM and 10 AM moved to 8 AM and 10:30; at 7:45 8 AM removed
  const given7am = [{ id: "g", scheduleId: "m", scheduledTime: ts(z(7)), wasGiven: true }] as never;
  const i3 = doseLinks({ timesAdded: { "1030": { at: ts(z(7, 30)), from: ts(z(10)), fromKey: "1000" } },
    timesRemoved: { "0700": { at: ts(z(7, 30)) }, "1000": { at: ts(z(7, 30)) }, "0800": { at: ts(z(7, 45)), from: ts(z(7)), fromKey: "0700" } } } as never, tz);
  check("fl63 #5 the 7 AM log is the removed 8 AM dose's: 10:30 not given", logsForSlot(z(10, 30), [z(10, 30)], given7am, tz, i3).length === 0);
  const i3old = doseLinks({ timesAdded: { "1030": { at: ts(z(7, 30)), from: ts(z(10)) } },
    timesRemoved: { "0700": { at: ts(z(7, 30)) }, "1000": { at: ts(z(7, 30)) }, "0800": { at: ts(z(7, 45)), from: ts(z(7)) } } }, tz);
  check("fl63 #5 old stamps (no old key): the nearest open time takes it, as before", logsForSlot(z(10, 30), [z(10, 30)], given7am, tz, i3old).length === 1);
  // Review fl63 i-1 (list 63 O5): 9:30 used again later by another dose. D 7 AM missed, at 8:30 moved to 9:30,
  // at 8:35 to 10; E 8 AM given, at 8:40 moved to 9:30, at 8:45 to 10:30 (9:30's note is now E's)
  const reused = doseLinks({ timesAdded: { "1000": { at: ts(z(8, 35)), from: ts(z(7)), fromKey: "0930" }, "1030": { at: ts(z(8, 45)), fromKey: "0930" } },
    timesRemoved: { "0700": { at: ts(z(8, 30)) }, "0800": { at: ts(z(8, 40)) }, "0930": { at: ts(z(8, 45)), fromKey: "0800" } } } as never, tz);
  const givenE = [{ id: "g", scheduleId: "m", scheduledTime: ts(z(8)), wasGiven: true }] as never;
  check("fl63 O5 i-1 the 8 AM log is E's: 10:30 given, D's 10 AM not",
    logsForSlot(z(10, 30), [z(10), z(10, 30)], givenE, tz, reused).length === 1 && logsForSlot(z(10), [z(10), z(10, 30)], givenE, tz, reused).length === 0);
  // A chain: 8 AM given; at 9 moved to 9:30, at 9:15 to 10, at 9:20 10 AM removed; 11 AM listed
  const given8 = [{ id: "g", scheduleId: "m", scheduledTime: ts(z(8)), wasGiven: true }] as never;
  const chain = doseLinks({ timesAdded: {}, timesRemoved: { "0800": { at: ts(z(9)) }, "0930": { at: ts(z(9, 15)), fromKey: "0800" },
    "1000": { at: ts(z(9, 20)), from: ts(z(8)), fromKey: "0930" } } } as never, tz);
  check("fl63 #5 moved twice, then removed: the 8 AM log stays with that dose, 11 AM not given", logsForSlot(z(11), [z(11)], given8, tz, chain).length === 0);
  // Review fl63 i-5: a malformed old key ("0999" would roll over to 10:39) is no old time: the 10:39 log is 10 AM's own
  const badKey = doseLinks({ timesAdded: { "1000": { at: ts(z(9)), fromKey: "0999" } }, timesRemoved: {} } as never, tz);
  check("fl64 i-5 a fromKey 0999 gives the 10 AM dose no old time (not 10:39)", badKey(z(10)).length === 0);
  // Review fl64 i-2: a malformed map key ("2460", "0875") is no time either, as in the app (they rolled over to 1 AM next day / 9:15)
  const badMapKey = doseLinks({ timesAdded: { "1000": { at: ts(z(9)), from: ts(z(6)), fromKey: "0600" } },
    timesRemoved: { "0600": { at: ts(z(9)) }, "2460": { at: ts(z(9, 30)), fromKey: "0700" }, "0875": { at: ts(z(9, 30)) } } } as never, tz);
  check("fl64 i-2 a map key 0875 is no time in between (not 9:15)", !badMapKey(z(10)).some((d) => d.getTime() === z(9, 15).getTime()));
  check("fl64 i-2 a map key 2460 is no removed time (not 1 AM next day)", badMapKey.gone(z(12)).every((g: { time: Date }) => g.time.getTime() < z(24).getTime()));
  // Review fl63 i-4: a put-back time's kept note carries a chain; as a row again it is no time in between
  const putBack = doseLinks({ timesAdded: { "0900": { at: ts(z(7, 45)), from: ts(z(7)), fromKey: "0800" }, "0800": { at: ts(z(7, 50)) } },
    timesRemoved: { "0700": { at: ts(z(7, 30)) }, "0800": { at: ts(z(7, 45)), fromKey: "0700" } } } as never, tz);
  check("fl63 i-4 a put-back time's kept note carries 9 AM's chain to 7 AM", putBack(z(9)).some((d) => d.getTime() === z(7).getTime()));
  const betweenMap = { timesAdded: { "1000": { at: ts(z(7)), from: ts(z(6)), fromKey: "0600" }, "0800": { at: ts(z(7, 20)) } } as Record<string, unknown>,
    timesRemoved: { "0600": { at: ts(z(7)) }, "0800": { at: ts(z(7, 10)), fromKey: "0730" } } };
  check("fl63 i-4 ... a put-back time isn't one a moved row had in between", !doseLinks(betweenMap as never, tz)(z(10)).some((d) => d.getTime() === z(8).getTime()));
  check("fl63 i-4 ... while taken off it was",
    doseLinks({ ...betweenMap, timesAdded: { "1000": betweenMap.timesAdded["1000"] } } as never, tz)(z(10)).some((d) => d.getTime() === z(8).getTime()));
  // Fresh list 66 #4 (review fl65 ii-1 option (b), ii-2): put back = a stamp AND listed; the same cases as the
  // app's late-rule-test and the server's dose-days-test
  {
    const base = { "1000": { at: ts(z(7)), from: ts(z(6)), fromKey: "0600" } };
    const notes = { "0600": { at: ts(z(7)) }, "0800": { at: ts(z(7, 10)), fromKey: "0730" } };
    const stray = { ...base, "0800": { at: ts(z(7, 20)) } };
    const two = [z(8), z(10)];
    const lg = (...ds: Date[]) => ds.map((d, i) => ({ id: `l${i}`, scheduleId: "m", scheduledTime: ts(d), wasGiven: true })) as never;
    const a = doseLinks({ scheduledTimes: two.map(ts), timesAdded: base, timesRemoved: notes } as never, tz);
    check("fl66 #4 a listed time with a note and no stamp takes its chain (7:30)", a(z(8)).map((d) => d.getTime()).join() === String(z(7, 30).getTime()));
    check("fl66 #4 ... logs 7:30 and 8:05: 8:00 given, 10:00 (a missed 6:00) not",
      logsForSlot(z(8), two, lg(z(7, 30), z(8, 5)), tz, a).length >= 1 && logsForSlot(z(10), two, lg(z(7, 30), z(8, 5)), tz, a).length === 0);
    check("fl66 #4 ... the 7:30 log alone: 8:00 given, 10:00 not",
      logsForSlot(z(8), two, lg(z(7, 30)), tz, a).length === 1 && logsForSlot(z(10), two, lg(z(7, 30)), tz, a).length === 0);
    const b = doseLinks({ scheduledTimes: [ts(z(10))], timesAdded: stray, timesRemoved: notes } as never, tz);
    check("fl66 #4 (fl65 ii-2) a stamp on a time not listed isn't put back: the 7:30 log marks 10:00 not given",
      logsForSlot(z(10), [z(10)], lg(z(7, 30)), tz, b).length === 0);
    const c = doseLinks({ scheduledTimes: two.map(ts), timesAdded: stray, timesRemoved: notes } as never, tz);
    check("fl66 #4 put back (stamp and listed): the 7:30 log is 8:00's, 10:00 not given",
      logsForSlot(z(8), two, lg(z(7, 30)), tz, c).length === 1 && logsForSlot(z(10), two, lg(z(7, 30)), tz, c).length === 0);
    // Review fl66 i-4 (as the app's late-rule-test): the times written for New York (a home-zone move not settled).
    // "Listed" is read on that clock: a put-back 8:00 is still put back
    const ny = (h: number) => new Date(Date.UTC(2026, 11, 8, h + 5));
    const other = doseLinks({ timesZoneRead: "America/New_York", scheduledTimes: [ny(8), ny(10)].map(ts), timesAdded: stray, timesRemoved: notes } as never, tz);
    check("fl66 i-4 another clock zone: put back is read on the times' clock, so 8:00 is no time 10:00 had in between",
      !other(z(10)).some((d) => d.getTime() === z(8).getTime()) && other.gone(z(12)).length === 0);
    check("fl66 i-4 ... the 7:30 log is 8:00's, 10:00 not given",
      logsForSlot(z(8), two, lg(z(7, 30)), tz, other).length === 1 && logsForSlot(z(10), two, lg(z(7, 30)), tz, other).length === 0);
    // fl66 O3b (3), fl64 i-1's family: a miss handed 1400 -> 2000 -> 1400, both removal notes naming each other
    // (as the app's late-rule-test and the server's dose-days-test)
    const eight2 = [z(8), z(14)];
    const loop = doseLinks({ scheduledTimes: eight2.map(ts), timesAdded: { "1400": { at: ts(z(15)), from: ts(z(14)), fromKey: "2000" } },
      timesRemoved: { "2000": { at: ts(z(15)), fromKey: "1400" }, "1400": { at: ts(z(15)), fromKey: "2000" } } } as never, tz);
    check("fl66 O3b (3) a 1400 -> 2000 -> 1400 loop: the readers stop", loop(z(14)).length <= 2);
    check("fl66 O3b (3) ... a 2:05 PM log is 2 PM's, not 8 AM's",
      logsForSlot(z(14), eight2, lg(z(14, 5)), tz, loop).length === 1 && logsForSlot(z(8), eight2, lg(z(14, 5)), tz, loop).length === 0);
    // Review fl66 i-1 (as the app's late-rule-test): 0700 -> 0800 -> 0900, 0800 listed again with no stamp
    const nine = [z(8), z(9)];
    const onward = doseLinks({ scheduledTimes: nine.map(ts), timesAdded: { "0900": { at: ts(z(7, 40)), fromKey: "0800" } },
      timesRemoved: { "0700": { at: ts(z(7, 10)) }, "0800": { at: ts(z(7, 40)), fromKey: "0700" } } } as never, tz);
    check("fl66 i-1 a time listed again that its dose moved on from holds no chain: the 7:00 log is 9:00's",
      logsForSlot(z(9), nine, lg(z(7)), tz, onward).length === 1 && logsForSlot(z(8), nine, lg(z(7)), tz, onward).length === 0);
    // Review fl63 i-3 (list 67 #7, as the app's late-rule-test and the server's dose-days-test): 9:00 put on yesterday
    // after its time, moved ahead at 7:30 to 10:00; 7:00 missed and removed at 9:30: 10:00 took the miss, kept 0900
    const heirSlots = [z(8, 30), z(10)];
    const heir = doseLinks({ scheduledTimes: heirSlots.map(ts), timesAdded: { "1000": { at: ts(z(7, 30)), from: ts(z(7)), fromKey: "0900" } },
      timesRemoved: { "0900": { at: ts(z(7, 30)) }, "0700": { at: ts(z(9, 30)) } } } as never, tz);
    check("fl63 i-3 the heir keeps its old key: the 9:00 log is 10:00's",
      logsForSlot(z(10), heirSlots, lg(z(9)), tz, heir).length === 1 && logsForSlot(z(8, 30), heirSlots, lg(z(9)), tz, heir).length === 0);
    // ... at 9:45 10:00 taken off: its note keeps 9:00, so the 9:00 log marks no other time (8:30)
    const heirGone = doseLinks({ scheduledTimes: [ts(z(8, 30))], timesAdded: {},
      timesRemoved: { "0900": { at: ts(z(7, 30)) }, "0700": { at: ts(z(9, 30)) }, "1000": { at: ts(z(9, 45)), fromKey: "0900" } } } as never, tz);
    check("fl63 i-3 ... 10:00 taken off: the 9:00 log marks no other time (8:30)", logsForSlot(z(8, 30), [z(8, 30)], lg(z(9)), tz, heirGone).length === 0);
  }
  const kept = doseLinks({ timesAdded: { "1000": { at: ts(z(9, 45)), from: ts(z(8)), fromKey: "0930" } },
    timesRemoved: { "0800": { at: ts(z(9)) }, "0930": { at: ts(z(9, 45)), fromKey: "0800" } } } as never, tz);
  const given930 = [{ id: "g", scheduleId: "m", scheduledTime: ts(z(9, 30)), wasGiven: true }] as never;
  check("fl63 #5 a log at the middle time follows the dose moved twice (10 AM), not 11 AM",
    logsForSlot(z(10), [z(10), z(11)], given930, tz, kept).length === 1 && logsForSlot(z(11), [z(10), z(11)], given930, tz, kept).length === 0);
}
// List 63 #i-6: another case or spaces around it is the same frequency (it read as due every day)
{
  const tz = "America/New_York";
  const start = new Date("2026-11-01T21:00:00Z");
  const on = (f: string, iso: string) => shouldGiveOn({ id: "m", frequency: f, startDate: start } as never, new Date(iso), tz);
  check("#i-6 \"weekly\": Nov 8 on, Nov 9 off", on("weekly", "2026-11-08T14:00:00Z") && !on("weekly", "2026-11-09T14:00:00Z"));
  check("#i-6 \" Every Other Day \": Nov 2 off", !on(" Every Other Day ", "2026-11-02T14:00:00Z"));
  check("#i-6 \"EVERY 3 DAYS\": Nov 2 off, Nov 4 on", !on("EVERY 3 DAYS", "2026-11-02T14:00:00Z") && on("EVERY 3 DAYS", "2026-11-04T14:00:00Z"));
  check("#i-6 \"every 2 weeks\": Nov 8 off", !on("every 2 weeks", "2026-11-08T14:00:00Z"));
  check("#i-6 \"Once Daily\" still every day", on("Once Daily", "2026-11-02T14:00:00Z"));
}
// A dose given with a blood glucose reading shows it (list 75 #7)
{
  const day = new Date(2026, 11, 12, 20, 0);
  const due = new Date(2026, 11, 12, 8, 0);
  const med = { id: "ins", medicationName: "Insulin", dosage: "2 units", isActive: true, scheduledTimes: [ts(new Date(2026, 0, 1, 8, 0))], startDate: ts(new Date(2026, 0, 1)) };
  const withReading = tasksFor({ petId: "rex", petName: "Rex", feeding: null, feedingLogs: [], medications: [med],
    medicationLogs: [{ id: "l1", scheduleId: "ins", scheduledTime: ts(due), actualTime: ts(new Date(2026, 11, 12, 8, 5)), ownerId: "u1", wasGiven: true, glucose: 320 }] }, day, { u1: "Priya" });
  check("glucose: the reading is on the dose's Done", withReading[0]?.done?.glucose === 320);
  const without = tasksFor({ petId: "rex", petName: "Rex", feeding: null, feedingLogs: [], medications: [med],
    medicationLogs: [{ id: "l1", scheduleId: "ins", scheduledTime: ts(due), actualTime: ts(new Date(2026, 11, 12, 8, 5)), ownerId: "u1", wasGiven: true, glucose: null }] }, day, { u1: "Priya" });
  check("glucose: none saved, none shown", without[0]?.done !== null && !("glucose" in (without[0]?.done || {})));
}
// A reminder with a date and no time (set at midnight) says "All day", not "12:00 AM" (Fresh list 78 #9)
{
  const den = "America/Denver";
  const midnight = new Date("2026-12-10T07:00:00Z"); // 12:00 AM in Denver
  check("all-day reminder: day and All day, no 12:00 AM", fmtDueDay(midnight, den).endsWith("· All day") && !fmtDueDay(midnight, den).includes("12:00"));
  check("all-day is midnight in the pet's zone: the same moment in New York is 2:00 AM", fmtDueDay(midnight, "America/New_York").includes("2:00"));
  check("a reminder at 9 AM keeps its time", fmtDueDay(new Date("2026-12-10T16:00:00Z"), den).includes("9:00"));
  check("all-day reminder isn't past due on its own day", !isPastDue(midnight, new Date("2026-12-10T22:00:00Z"), den));
  check("but is the next day", isPastDue(midnight, new Date("2026-12-11T08:00:00Z"), den));
  check("a timed one is past due right after its time", isPastDue(new Date("2026-12-10T16:00:00Z"), new Date("2026-12-10T16:01:00Z"), den));
}
// D19 (review fl61 H4): two meals with the same name that day are numbered in time order
{
  const at = (h: number, m = 0) => new Date(2026, 11, 8, h, m);
  const eq = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);
  check("D19 three names: none numbered", eq(numberedMealNames([at(7), at(12), at(18)]), ["Breakfast", "Lunch", "Dinner"]));
  check("D19 Dinner moved to 9 AM: Breakfast 2", eq(numberedMealNames([at(7), at(9)]), ["Breakfast", "Breakfast 2"]));
  check("D19 by time, not by the order given", eq(numberedMealNames([at(9), at(12), at(7, 30)]), ["Breakfast 2", "Lunch", "Breakfast"]));
  check("D19 same minute: the order given", eq(numberedMealNames([at(8), at(8)]), ["Breakfast", "Breakfast 2"]));
  const feeding = { feedingInfo: {}, scheduleItems: [
    { id: "pm", time: ts(new Date(2026, 0, 1, 9, 0)), portion: "1 cup" },
    { id: "am", time: ts(new Date(2026, 0, 1, 7, 0)), portion: "1 cup" }] };
  const meals = tasksFor({ petId: "rex", petName: "Rex", feeding, feedingLogs: [], medications: [], medicationLogs: [] } as never, at(6), {})
    .filter((x) => x.kind === "feeding");
  check("D19 Today: 7:00 Breakfast, 9:00 Breakfast 2", meals.find((x) => x.itemId === "am")?.title === "Breakfast" && meals.find((x) => x.itemId === "pm")?.title === "Breakfast 2");
}
// D42 (fl83 b-14): on the resume day, doses the pause excused are left out of "N of M done"
{
  const resumed = { ...med, scheduledTimes: [ts(new Date(2026, 0, 1, 8, 0)), ts(new Date(2026, 0, 1, 20, 0))],
    pauses: [{ from: ts(new Date(2026, 10, 11, 18, 0)), to: ts(new Date(2026, 10, 12, 10, 0)) }] };
  const at1 = new Date(2026, 10, 12, 13, 0);
  const pd = (logs: object[]) => ({ petId: "rex", petName: "Rex", feeding: null, feedingLogs: [], medications: [resumed], medicationLogs: logs });
  const open = tasksFor(pd([]) as never, at1, {});
  const am = open.find((t) => t.time.getHours() === 8), pm = open.find((t) => t.time.getHours() === 20);
  check("D42 the 8 AM dose in the pause is still listed", !!am && am.dueWhilePaused === true);
  check("D42 and left out of the count", !!am && !countsToward(am));
  check("D42 the 8 PM dose after the resume counts", !!pm && !pm.dueWhilePaused && countsToward(pm));
  const given = tasksFor(pd([{ id: "g", scheduleId: "m1", scheduledTime: ts(new Date(2026, 10, 12, 8, 0)), actualTime: ts(new Date(2026, 10, 12, 12, 0)), ownerId: "u1", wasGiven: true }]) as never, at1, {});
  const amGiven = given.find((t) => t.time.getHours() === 8);
  check("D42 checked off, it counts (as given)", !!amGiven?.done && countsToward(amGiven));
  const never = tasksFor(day([]) as never, at1, {});
  check("D42 a medication never paused: every dose counts", never.every((t) => !t.dueWhilePaused && countsToward(t)));
}
// Review fl93 f: Add a Pet's birthday is the day picked on the pet's calendar, whatever the browser's zone
{
  const tokyo = birthdayAt("2020-04-12", "Asia/Tokyo")!;
  check("fl93 f birthday: noon in the pet's zone", tokyo.toISOString() === "2020-04-12T03:00:00.000Z");
  const la = birthdayAt("2020-04-12", "America/Los_Angeles")!;
  check("fl93 f birthday: noon Los Angeles (PDT)", la.toISOString() === "2020-04-12T19:00:00.000Z");
  check("fl93 f birthday: the same day on the pet's calendar (12 on Apr 12 2032, 11 the day before)",
    wholeYears(tokyo, new Date("2032-04-11T16:00:00Z"), "Asia/Tokyo") === 12 && wholeYears(tokyo, new Date("2032-04-11T14:00:00Z"), "Asia/Tokyo") === 11);
  check("fl93 f birthday: Kiritimati (UTC+14) keeps its day", birthdayAt("2020-01-01", "Pacific/Kiritimati")!.toISOString() === "2019-12-31T22:00:00.000Z");
  check("fl93 f birthday: not a date", birthdayAt("", "Asia/Tokyo") === null && birthdayAt("2021-02-29", "Asia/Tokyo") === null && birthdayAt("2020-13-01") === null);
  check("fl93 f birthday: Feb 29 in a leap year", birthdayAt("2020-02-29", "UTC")!.toISOString() === "2020-02-29T12:00:00.000Z");
  // Today's date for the field's max and the future check: the pet's, not the browser's
  const at = new Date("2026-12-18T20:00:00Z"); // Dec 19 in Tokyo, Dec 18 in Los Angeles
  check("fl93 f today on the pet's calendar", dayInput(at, "Asia/Tokyo") === "2026-12-19" && dayInput(at, "America/Los_Angeles") === "2026-12-18");
}
// Review fl93 e: a sitter's pet copy with no home zone reads on the share's zone, as the app
{
  check("fl93 e no zone on the pet: the share's", withShareZone({ name: "Rex" } as { name: string; homeTimeZone?: string }, "America/Denver").homeTimeZone === "America/Denver");
  check("fl93 e the pet's own zone wins", withShareZone({ homeTimeZone: "Asia/Tokyo" }, "America/Denver").homeTimeZone === "Asia/Tokyo");
  check("fl93 e a bad pet zone: the share's", withShareZone({ homeTimeZone: "Not/AZone" }, "America/Denver").homeTimeZone === "America/Denver");
  const p = { homeTimeZone: undefined };
  check("fl93 e neither: unchanged (the browser's)", withShareZone(p, "nope") === p && withShareZone(p, undefined) === p);
}
console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
