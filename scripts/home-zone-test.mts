// Web Today in the pet's home time zone (Fresh list 16 Z3): a browser in Tokyo
// looking after a Los Angeles pet sees the LA day and clock, and its check-offs
// get the same day and ID as the app's and the server's. Run: node scripts/home-zone-test.mts
process.env.TZ = "Asia/Tokyo"; // this "browser" is in Tokyo
const { tasksFor, feedingLogDoc, mealServedOn, shouldGiveOn, dateIn, awayLabel, awayLabels, petClockTimes, wallInputs, fromWallInputs, fmtDayTime, feedingLogId, partsIn, mealClockTime, doseLogTime, doseLogId } = await import("../app/app/today.ts");

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const ts = (date: Date) => ({ toDate: () => date });
const LA = "America/Los_Angeles";

// Friday Nov 13, 2026, 10:00 AM in LA = 3:00 AM Saturday Nov 14 in Tokyo
const now = new Date("2026-11-13T18:00:00Z");
const SEVEN_AM_LA = new Date("2026-01-01T15:00:00Z");
const EIGHT_AM_LA = new Date("2026-01-01T16:00:00Z");
const feeding = { scheduleItems: [{ id: "am", time: ts(SEVEN_AM_LA) }, { id: "fri", time: ts(new Date("2026-01-01T20:00:00Z")) }],
  mealDays: { fri: { weekdays: [5] } } };
const pet = (feedingLogs: object[], medicationLogs: object[] = [], medications: object[] = []) =>
  ({ petId: "rex", petName: "Rex", timeZone: LA, feeding, feedingLogs, medications, medicationLogs });

// Breakfast checked off by a sitter in LA (the app: noon LA, ID with the LA day)
const sitterLog = { id: "am_2026-11-13", scheduleItemId: "am", completedByName: "Sam", completedBy: "sam",
  completedAt: ts(new Date("2026-11-13T15:10:00Z")), date: ts(new Date("2026-11-13T20:00:00Z")) };
const t1 = tasksFor(pet([sitterLog]) as never, now, {});
const am = t1.find((t) => t.itemId === "am");
check("breakfast is at 7:00 AM LA today (Nov 13)", am?.time.toISOString() === "2026-11-13T15:00:00.000Z");
check("named for LA's morning (Breakfast, not Tokyo's midnight)", am?.title === "Breakfast");
check("the LA sitter's check-off shows on the same day", am?.done?.by === "Sam");
check("the task carries the pet's zone (times shown in LA)", am?.timeZone === LA);
check("Friday-only meal is served (Friday in LA, Saturday in Tokyo)", !!t1.find((t) => t.itemId === "fri"));
check("mealServedOn: the LA weekday", mealServedOn({ weekdays: [5] }, now, LA) && !mealServedOn({ weekdays: [5] }, now));

// An old check-off from a co-owner in Tokyo, dated at Tokyo noon (= 7 PM the day before in LA): its ID says Nov 13
const tokyoNoon = { ...sitterLog, completedByName: "Kei", date: ts(new Date("2026-11-13T03:00:00Z")) };
check("an old log dated at another zone's noon counts by its ID's day", tasksFor(pet([tokyoNoon]) as never, now, {}).find((t) => t.itemId === "am")?.done?.by === "Kei");
const yesterdayById = { ...sitterLog, id: "am_2026-11-12", completedByName: "Old", date: ts(new Date("2026-11-13T03:00:00Z")) };
check("…and yesterday's ID isn't today's, whatever its date", !tasksFor(pet([yesterdayById]) as never, now, {}).find((t) => t.itemId === "am")?.done);
const randomId = { ...sitterLog, id: "x9", completedByName: "Older", date: ts(new Date("2026-11-13T08:00:00Z")) }; // LA midnight
check("a log without a day in its ID counts by its date in LA", tasksFor(pet([randomId]) as never, now, {}).find((t) => t.itemId === "am")?.done?.by === "Older");

// A check-off made here (Tokyo browser) on the LA pet: LA's day, noon LA, the app's ID
const made = feedingLogDoc("rex", "am", "u1", "Kei", now, "all", am!.time, LA);
check("check-off ID has the LA day", made.id === "am_2026-11-13");
check("dated noon LA", (made.data.date as Date).toISOString() === "2026-11-13T20:00:00.000Z");
check("no meal given: no mealTime/mealPortion (older callers)", !("mealTime" in made.data) && !("mealPortion" in made.data));
check("the task carries its meal time on LA's clock (07:00, not Tokyo's 00:00)", am?.mealTime === "07:00");
const labeled = feedingLogDoc("rex", "am", "u1", "Kei", now, "all", am!.time, LA, { time: am!.mealTime, portion: "  1 cup  " });
check("check-off saves mealTime on the pet's clock", (labeled.data as Record<string, unknown>).mealTime === "07:00");
check("…and the trimmed portion", (labeled.data as Record<string, unknown>).mealPortion === "1 cup");
const long = feedingLogDoc("rex", "am", "u1", "Kei", now, "all", am!.time, LA, { time: "7:00", portion: "x".repeat(300) }).data as Record<string, unknown>;
check("a malformed time is left out, a long portion cut to 200", !("mealTime" in long) && (long.mealPortion as string).length === 200);
check("an empty portion is left out", !("mealPortion" in feedingLogDoc("rex", "am", "u1", "Kei", now, "all", am!.time, LA, { time: "07:00", portion: " " }).data));
check("feedingLogId in LA vs this browser", feedingLogId("am", now, LA) === "am_2026-11-13" && feedingLogId("am", now) === "am_2026-11-14");

// Fresh list 34 #6: a meal moved to another time is due again
const at = (mt?: string, id = "am_2026-11-13") => ({ ...sitterLog, id, ...(mt ? { mealTime: mt } : {}) });
const amOf = (logs: unknown[]) => tasksFor(pet(logs) as never, now, {}).find((t) => t.itemId === "am");
check("retimed: a check-off made at another time isn't done", !amOf([at("06:00")])?.done);
check("…and the task remembers it as held", amOf([at("06:00")])?.held?.mealTime === "06:00");
check("same time: done", !!amOf([at("07:00")])?.done);
check("no mealTime (older app/web): counts by id", !!amOf([at()])?.done);
check("a _HHmm_ check-off at the current time is done", amOf([at("06:00"), at("07:00", "am_0700_2026-11-13")])?.done?.logId === "am_0700_2026-11-13");
check("an old-time _HHmm_ log alone isn't done", !amOf([at("06:00", "am_0600_2026-11-13")])?.done);
check("new check-off keeps the plain ID without a held log", feedingLogDoc("rex", "am", "u1", "Kei", now, "all", am!.time, LA, { time: "07:00" }).id === "am_2026-11-13");
check("held at another time: _HHmm_ ID", feedingLogDoc("rex", "am", "u1", "Kei", now, "all", am!.time, LA, { time: "07:00" }, { mealTime: "06:00" }).id === "am_0700_2026-11-13");
check("held without a time or at the same time: plain ID", feedingLogDoc("rex", "am", "u1", "Kei", now, "all", am!.time, LA, { time: "07:00" }, {}).id === "am_2026-11-13");
// Review fl34 #1 (option b): still due, but the row says it was fed before the move
const note = (amOf([at("06:00")])?.fedBeforeMove || "").replace(/ /g, " ");
check(`fed before it moved: "${note}"`, note === "Fed at 7:10 AM, before it moved to 7:00 AM");
check("done at the new time: no note", !amOf([at("06:00"), at("07:00", "am_0700_2026-11-13")])?.fedBeforeMove);
check("done at its time: no note", !amOf([at("07:00")])?.fedBeforeMove && !amOf([at()])?.fedBeforeMove);
check("nothing checked off: no note", !amOf([])?.fedBeforeMove);
const didnt = (amOf([{ ...at("06:00"), amount: "none" }])?.fedBeforeMove || "");
check("didn't eat: says checked off", didnt.startsWith("Checked off at"));

// Doses: 8 AM LA daily; the log's scheduledTime is that instant
const med = { id: "m1", medicationName: "Apoquel", frequency: "Daily", isActive: true, scheduledTimes: [ts(EIGHT_AM_LA)],
  startDate: ts(new Date("2026-11-01T07:00:00Z")) };
const doseLog = { id: "m1-x", scheduleId: "m1", scheduledTime: ts(new Date("2026-11-13T16:00:00Z")),
  actualTime: ts(new Date("2026-11-13T16:05:00Z")), ownerId: "sam", wasGiven: true };
const t2 = tasksFor(pet([], [doseLog], [med]) as never, now, { sam: "Sam" });
const dose = t2.find((t) => t.kind === "medication");
check("dose at 8:00 AM LA today", dose?.time.toISOString() === "2026-11-13T16:00:00.000Z");
check("the LA dose log matches it", dose?.done?.by === "Sam");
// Weekly from Friday Nov 6 (LA midnight = 5 PM Nov 6 Tokyo): due on LA's Friday
const weekly = { ...med, frequency: "Weekly", startDate: ts(new Date("2026-11-06T08:00:00Z")) };
check("weekly: due on the LA day", shouldGiveOn(weekly, now, LA) && !shouldGiveOn(weekly, now));

// Clock changes in LA
check("8 AM on the March change day (PDT)", dateIn(2026, 2, 8, 8, 0, LA).toISOString() === "2026-03-08T15:00:00.000Z");
check("8 AM on the November change day (PST)", dateIn(2026, 10, 1, 8, 0, LA).toISOString() === "2026-11-01T16:00:00.000Z");

// The "<city> time" label
check("label while away", awayLabel([LA], now, "Asia/Tokyo") === "Los Angeles time");
check("no label at home", awayLabel([LA], now, LA) === null);
// Tijuana keeps US clock changes by law. (Vancouver was used before, but newer tz data
// keeps British Columbia on UTC-7 from November 2026, so Node versions disagreed.)
check("no label in a zone with the same clock (Tijuana)", awayLabel([LA], now, "America/Tijuana") === null);
check("no label without a home zone", awayLabel([undefined], now, "Asia/Tokyo") === null);

// Today's away label per pet (review 2026-12-01 #15)
const DEN = "America/Denver";
const both = awayLabels([{ id: "a", tz: LA }, { id: "b", tz: LA }], now, "Asia/Tokyo");
check("same home zone: one label above the list", both.shared === "Los Angeles time" && Object.keys(both.perPet).length === 0);
const mixed = awayLabels([{ id: "a", tz: LA }, { id: "b", tz: DEN }], now, "Asia/Tokyo");
check("two home zones: a label per pet", mixed.shared === null && mixed.perPet.a === "Los Angeles time" && mixed.perPet.b === "Denver time");
const halfHome = awayLabels([{ id: "a", tz: LA }, { id: "b", tz: DEN }], now, LA);
check("browser in one pet's zone: only the other pet labeled", halfHome.shared === null && !halfHome.perPet.a && halfHome.perPet.b === "Denver time");
check("at home: no labels", awayLabels([{ id: "a", tz: LA }], now, LA).shared === null && Object.keys(awayLabels([{ id: "a", tz: LA }], now, LA).perPet).length === 0);

// The visit report's "What you did today": each dose on its own pet's clock, as Next up (D48 b, list 89 O1)
const reportDose = new Date("2026-11-13T16:00:00Z"); // 8:00 AM in Los Angeles, 9:00 AM in Denver
const mixedTimes = petClockTimes([{ petId: "a", time: reportDose, timeZone: LA }, { petId: "b", time: reportDose, timeZone: DEN }], now, "Asia/Tokyo");
check("report, two home zones: each dose on its pet's clock, labeled", mixedTimes.shared === null
  && mixedTimes.times[0] === "8:00 AM (Los Angeles time)" && mixedTimes.times[1] === "9:00 AM (Denver time)");
const oneZone = petClockTimes([{ petId: "a", time: reportDose, timeZone: DEN }, { petId: "b", time: reportDose, timeZone: DEN }], now, "Asia/Tokyo");
check("report, one home zone: one label above, plain times", oneZone.shared === "Denver time" && oneZone.times.join() === "9:00 AM,9:00 AM");
const halfTimes = petClockTimes([{ petId: "a", time: reportDose, timeZone: LA }, { petId: "b", time: reportDose, timeZone: DEN }], now, LA);
check("report, browser in one pet's zone: only the other labeled", halfTimes.shared === null
  && halfTimes.times[0] === "8:00 AM" && halfTimes.times[1] === "9:00 AM (Denver time)");

// Reminder times on the pet's home clock (review 2026-12-01 #15)
const NINE_AM_LA = new Date("2026-12-01T17:00:00Z");
check("inputs show the home clock", JSON.stringify(wallInputs(NINE_AM_LA, LA)) === JSON.stringify({ day: "2026-12-01", time: "09:00" }));
check("inputs read back on the home clock", fromWallInputs("2026-12-01", "09:00", LA)?.getTime() === NINE_AM_LA.getTime());
check("Tokyo inputs differ for the same moment", wallInputs(NINE_AM_LA, "Asia/Tokyo").day === "2026-12-02");
check("bad input: null", fromWallInputs("2026-12", "09:00", LA) === null && fromWallInputs("2026-12-01", "9am", LA) === null);
check("shown on the home clock", fmtDayTime(NINE_AM_LA, LA).endsWith("9:00 AM") && fmtDayTime(NINE_AM_LA, "Asia/Tokyo").endsWith("2:00 AM"));

// Sitter link dates on the pets' home clock (hand-check 19 finding 4): this
// Tokyo browser's link for an LA pet ends at 11:59 PM LA on the last day
const { dayAt } = await import("../app/app/links.ts");
check("link's last day ends 11:59 PM at home", dayAt("2026-12-03", 23, 59, LA)?.toISOString() === "2026-12-04T07:59:00.000Z");
check("link's first day starts midnight at home", dayAt("2026-12-01", 0, 0, LA)?.toISOString() === "2026-12-01T08:00:00.000Z");
check("summer time too (PDT)", dayAt("2026-07-04", 23, 59, LA)?.toISOString() === "2026-07-05T06:59:00.000Z");
check("no zone: the browser's (Tokyo)", dayAt("2026-12-03", 23, 59)?.toISOString() === "2026-12-03T14:59:00.000Z");
check("a bad zone falls back to the browser's", dayAt("2026-12-03", 23, 59, "Nowhere/Here")?.toISOString() === "2026-12-03T14:59:00.000Z");

// Review fl34 #2: checked off at "06:00" on a copy that hadn't seen the move to 07:00
const movedAt = (iso: string, time = "07:00") => ({ petId: "rex", petName: "Rex", timeZone: LA, feedingLogs: [at("06:00")], medications: [], medicationLogs: [],
  feeding: { ...feeding, mealMoves: { am: { at: ts(new Date(iso)), time } } } });
const staleTask = tasksFor(movedAt("2026-11-13T15:05:00Z") as never, now, {}).find((t) => t.itemId === "am");
check("made after the move (7:05) on a stale copy: done, no note", !!staleTask?.done && !staleTask?.fedBeforeMove);
const beforeTask = tasksFor(movedAt("2026-11-13T15:20:00Z") as never, now, {}).find((t) => t.itemId === "am");
check("made before the move (7:20): not done, the note", !beforeTask?.done && !!beforeTask?.fedBeforeMove);
const otherTask = tasksFor(movedAt("2026-11-13T15:05:00Z", "06:30") as never, now, {}).find((t) => t.itemId === "am");
check("recorded move to another time (moved again since): not done", !otherTask?.done);

// Review fl34 #4: the pet's home zone just moved to Denver; the schedule's times
// are still LA's (timesZone), not moved to the same clock time there yet
const zoneMoved = (logs: object[], sched: object = { ...feeding, timesZone: LA }) =>
  ({ petId: "rex", petName: "Rex", timeZone: DEN, feeding: sched, feedingLogs: logs, medications: [], medicationLogs: [] });
const mid = tasksFor(zoneMoved([at("07:00")]) as never, now, {}).find((t) => t.itemId === "am");
check("zone moved, times not yet: the 07:00 check-off still counts", !!mid?.done);
const midNew = tasksFor(zoneMoved([]) as never, now, {}).find((t) => t.itemId === "am");
check("and a check-off made then stores 07:00 (not 08:00)", midNew?.mealTime === "07:00");
const settled = tasksFor(zoneMoved([], { ...feeding, timesZone: DEN }) as never, now, {}).find((t) => t.itemId === "am");
check("times on Denver's clock: read there (08:00 for this instant)", settled?.mealTime === "08:00");
const unmarked = tasksFor(zoneMoved([], feeding) as never, now, {}).find((t) => t.itemId === "am");
check("no timesZone: the pet's zone, as before", unmarked?.mealTime === "08:00");
const read = tasksFor(zoneMoved([], { ...feeding, timesZone: DEN, timesZoneRead: LA }) as never, now, {}).find((t) => t.itemId === "am");
check("a save not settled yet: the zone it was read in", read?.mealTime === "07:00");

// Fresh list 36 #6: in that window the row's time is the schedule's clock too
// (7:00 AM Denver, not 8:00), so the due/overdue time and title agree with it
const hm = (d?: Date) => { const p = d && partsIn(d, DEN); return p ? `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}` : ""; };
check("zone moved, times not yet: the row's time is 07:00 Denver", hm(midNew?.time) === "07:00");
check("times on Denver's clock: 08:00 as stored", hm(settled?.time) === "08:00" && hm(unmarked?.time) === "08:00");
check("a save not settled yet: 07:00", hm(read?.time) === "07:00");
check("mealClockTime: same instant when the zones match", mealClockTime(SEVEN_AM_LA, { timesZone: LA }, LA).getTime() === SEVEN_AM_LA.getTime());
check("mealClockTime: LA's 7:00 read in Denver is Denver's 7:00", mealClockTime(SEVEN_AM_LA, { timesZone: LA }, DEN).toISOString() === "2026-01-01T14:00:00.000Z");
check("mealClockTime: no mark or no zone: as stored", mealClockTime(SEVEN_AM_LA, {}, DEN).getTime() === SEVEN_AM_LA.getTime()
  && mealClockTime(SEVEN_AM_LA, { timesZone: LA }, undefined).getTime() === SEVEN_AM_LA.getTime());

// Fresh list 36 #7: a meal an offline additions save marked with the zone it was
// picked in (its own timesZoneRead, until the server settles it) is read on that
// clock, not the list's; its neighbours stay on the list's
const ownMark = (mark: string, list: object) => ({ ...feeding, ...list,
  scheduleItems: feeding.scheduleItems.map((i) => (i.id === "am" ? { ...i, timesZoneRead: mark } : i)) });
const picked = tasksFor(zoneMoved([], ownMark(LA, { timesZone: DEN })) as never, now, {}).find((t) => t.itemId === "am");
check("meal picked in LA, list on Denver: stores 07:00, row at 07:00", picked?.mealTime === "07:00" && hm(picked?.time) === "07:00");
check("and its 07:00 check-off counts", !!tasksFor(zoneMoved([at("07:00")], ownMark(LA, { timesZone: DEN })) as never, now, {}).find((t) => t.itemId === "am")?.done);
const pickedDen = tasksFor(zoneMoved([], ownMark(DEN, { timesZone: LA, timesZoneRead: LA })) as never, now, {}).find((t) => t.itemId === "am");
check("the meal's mark beats the list's timesZoneRead", pickedDen?.mealTime === "08:00" && hm(pickedDen?.time) === "08:00");
const badMark = tasksFor(zoneMoved([], ownMark("Nowhere/Here", { timesZone: LA })) as never, now, {}).find((t) => t.itemId === "am");
check("an unreadable meal mark: the list's", badMark?.mealTime === "07:00");
check("mealClockTime: the meal's own mark", mealClockTime(SEVEN_AM_LA, { timesZone: DEN }, DEN, { timesZoneRead: LA }).toISOString() === "2026-01-01T14:00:00.000Z");

// fl36 follow-up: doses read on the schedule's clock between a home-zone move and
// the server moving the schedule. Biscuit's 8 AM / 8 PM Apoquel stored for LA
// (16:00Z / 04:00Z), the pet now in New York, at noon New York on Dec 3.
{
  const NY = "America/New_York";
  const noonNY = new Date("2026-12-03T17:00:00Z");
  const apoquel = (marks: object) => ({ id: "med1", medicationName: "Apoquel", dosage: "5.4 mg", frequency: "Twice Daily", isActive: true,
    startDate: ts(new Date("2026-11-03T22:30:00Z")), scheduledTimes: [ts(new Date("2026-12-03T16:00:00Z")), ts(new Date("2026-12-04T04:00:00Z"))], ...marks });
  const given = { id: "med1-1796313600", scheduleId: "med1", scheduledTime: ts(new Date("2026-12-03T16:00:00Z")), actualTime: ts(new Date("2026-12-03T16:05:00Z")), wasGiven: true, ownerId: "u" };
  const day = (marks: object, logs: object[] = []) => ({ petId: "biscuit", petName: "Biscuit", timeZone: NY, feeding: null, feedingLogs: [], medications: [apoquel(marks)], medicationLogs: logs });
  const doses = tasksFor(day({ timesZone: LA }, [given]) as never, noonNY, {}).filter((t) => t.kind === "medication");
  check("dose not moved yet: 8 AM / 8 PM New York", doses.map((t) => t.time.toISOString()).join() === "2026-12-03T13:00:00.000Z,2026-12-04T01:00:00.000Z");
  check("dose not moved yet: this morning's LA log counts for 8 AM", !!doses[0].done && !doses[1].done);
  check("dose not moved yet: written on the schedule's clock (LA 8 PM = 04:00Z) with the app's ID",
    doses[1].logTime?.toISOString() === "2026-12-04T04:00:00.000Z" && doseLogId("med1", doses[1].logTime!) === "med1-1796356800");
  // keepClockTimes moved the times and the log together
  const settled = tasksFor(day({ timesZone: NY, scheduledTimes: [ts(new Date("2026-12-03T13:00:00Z")), ts(new Date("2026-12-04T01:00:00Z"))] }, [{ ...given, scheduledTime: ts(new Date("2026-12-03T13:00:00Z")) }]) as never,
    noonNY, {}).filter((t) => t.kind === "medication");
  check("dose moved: same rows, no logTime", settled.map((t) => t.time.toISOString()).join() === doses.map((t) => t.time.toISOString()).join()
    && !!settled[0].done && settled.every((t) => !t.logTime));
  const plain = tasksFor(day({}) as never, noonNY, {}).filter((t) => t.kind === "medication");
  check("dose without a mark: the pet's zone, as before (11 AM)", plain[0].time.toISOString() === "2026-12-03T16:00:00.000Z");
  check("doseLogTime: same zone is the dose time", doseLogTime(noonNY, { timesZone: NY }, NY).getTime() === noonNY.getTime());

  // Review 2026-12-04-fl41 #2 (Fresh list 42 #1): moved LA -> London, 2:00 and 3:30 AM
  // doses on LA's clock on Mar 8, when LA skips 2-3 AM. The 2 AM dose's log is 2 AM LA
  // by date(from:) (3 AM PDT, 10:00Z); read back it was 3 AM London, the 3:30 row's hour.
  const LDN = "Europe/London";
  const gapMed = { id: "med2", medicationName: "Pill", frequency: "Twice Daily", isActive: true, timesZone: LA,
    startDate: ts(new Date("2026-01-01T00:00:00Z")), scheduledTimes: [ts(new Date("2026-01-15T10:00:00Z")), ts(new Date("2026-01-15T11:30:00Z"))] };
  const gapLog = { id: "med2-1772964000", scheduleId: "med2", scheduledTime: ts(new Date("2026-03-08T10:00:00Z")), actualTime: ts(new Date("2026-03-08T02:05:00Z")), wasGiven: true, ownerId: "u" };
  const gap = tasksFor({ petId: "rex", petName: "Rex", timeZone: LDN, feeding: null, feedingLogs: [], medications: [gapMed], medicationLogs: [gapLog] } as never,
    new Date("2026-03-08T04:00:00Z"), {}).filter((t) => t.kind === "medication");
  check("LA -> London gap day: rows 2:00 and 3:30 AM London", gap.map((t) => t.time.toISOString()).join() === "2026-03-08T02:00:00.000Z,2026-03-08T03:30:00.000Z");
  check("LA -> London gap day: the 2 AM log ticks 2:00, not 3:30", !!gap[0].done && !gap[1].done);
  check("LA -> London gap day: the 2 AM row writes the app's log time (10:00Z)", gap[0].logTime?.toISOString() === "2026-03-08T10:00:00.000Z");

  // Review fl42: Nuuk skips 23:00-24:00 on Mar 28, so last night's 11:30 PM dose (Nuuk's
  // clock) logs past midnight (01:30Z Mar 29). Read on today's clock it filled today's 3 AM row.
  const nuukMed = { id: "med3", medicationName: "Pill", frequency: "Twice Daily", isActive: true, timesZone: "America/Nuuk",
    startDate: ts(new Date("2026-01-01T00:00:00Z")), scheduledTimes: [ts(new Date("2026-01-16T01:30:00Z")), ts(new Date("2026-01-15T05:00:00Z"))] };
  const nuukLog = { id: "yest2330", scheduleId: "med3", scheduledTime: ts(new Date("2026-03-29T01:30:00Z")), actualTime: ts(new Date("2026-03-29T01:35:00Z")), wasGiven: true, ownerId: "u" };
  const nuuk = tasksFor({ petId: "rex", petName: "Rex", timeZone: LDN, feeding: null, feedingLogs: [], medications: [nuukMed], medicationLogs: [nuukLog] } as never,
    new Date("2026-03-29T09:00:00Z"), {}).filter((t) => t.kind === "medication");
  check("Nuuk -> London: last night's 11:30 PM log doesn't tick today's doses", nuuk.length === 2 && nuuk.every((t) => !t.done));
}

// Why a sitter link wasn't made (list 78 #1)
const { linkMakeError } = await import("../app/app/links.ts");
const fn = (code: string, message: string) => ({ code: `functions/${code}`, message });
const reach = "Link not made: couldn't reach PetBindr. Check your connection and try again.";
check("browser offline: couldn't reach", linkMakeError(fn("internal", "INTERNAL [500]"), true) === reach);
check("request with no answer: couldn't reach", linkMakeError(fn("internal", "internal [0]"), false) === reach);
check("unavailable: couldn't reach", linkMakeError(fn("unavailable", "unavailable [503]"), false) === reach);
check("a refusal keeps the function's words", linkMakeError(fn("invalid-argument", "Links can last up to 30 days. [400]"), false) === "Links can last up to 30 days.");
check("a crash isn't a connection problem", linkMakeError(fn("internal", "INTERNAL [500]"), false).includes("something went wrong"));
check("a bare code isn't shown", linkMakeError(fn("unauthenticated", "Unauthenticated [401]"), false).includes("something went wrong"));

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
