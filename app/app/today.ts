// Today's feedings and doses for the web app (petbindr.com/app), worked out
// the same way as the iPhone app (PetBindr/TodayTasks.swift) and the server
// (functions/index.js shouldGiveOn / doseTimesToday). Days and times are the
// pet's home time zone (pets/{id}.homeTimeZone, Fresh list 16): a co-owner or
// sitter in another zone sees the pet's day and clock, like the app and the
// server. Without one (an older pet, or tests), the browser's own zone.

export type FeedingAmount = "all" | "some" | "none";

// pending: saved on this device, not sent yet (no signal). skipped: a dose marked "Not given"
// glucose: a blood glucose reading saved with the dose, in mg/dL (list 75 #7)
export type Done = { by: string; at: Date; amount: FeedingAmount; logId: string; byUserId: string; pending?: boolean; skipped?: boolean; glucose?: number };

export type TodayTask = {
  key: string;
  kind: "feeding" | "medication";
  petId: string;
  petName: string;
  itemId: string; // feeding schedule item id, or medication schedule id
  title: string;  // "Breakfast" / medication name
  detail: string; // portion / dosage
  time: Date;
  done: Done | null;
  /** The pet's home time zone (undefined: the browser's) */
  timeZone?: string;
  /** A meal's time "HH:mm" on the pet's home clock, from the schedule (feeding only):
   *  saved with its check-off, like the app's FeedingLogEntry.mealTime */
  mealTime?: string;
  /** The log held under the meal's plain ID today, when it was made at another
   *  time (the meal was moved since): a new check-off then gets its own ID */
  held?: { mealTime?: string } | null;
  /** Checked off today before the meal was moved to another time (review fl34 #1):
   *  still due, and the row says "Fed at 7:02 AM, before it moved to 8:00 AM" */
  fedBeforeMove?: string | null;
  /** A dose's time on the schedule's own clock (doseLogTime): what its log is
   *  written at and its ID made from. Absent: `time` */
  logTime?: Date;
  /** When it reads "Overdue" if not done by then, by the app's late rule (the late rule, below);
   *  null: not late today (its time had passed when it was put there, or fed before it
   *  was moved). `lateSince`: the time "Overdue since" names (a dose moved after it was
   *  missed: its old time) */
  lateAt?: Date | null;
  lateSince?: Date;
  /** A dose due while its medication was paused (list 83 D12): listed and can be
   *  checked off, but left out of "N of M done" until it is (D42, `countsToward`) */
  dueWhilePaused?: boolean;
};

/** Counts toward Today's "N of M done": not a dose the pause excused, unless it was
 *  checked off (D42; the app's TodayTask.isExcusedByPause) */
export function countsToward(t: TodayTask): boolean {
  return !!t.done || !t.dueWhilePaused;
}

// Firestore values arrive as Timestamps; tests pass Dates
export type Stamp = { toDate(): Date } | Date | null | undefined;
export function toDate(v: Stamp): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  return typeof v.toDate === "function" ? v.toDate() : null;
}

// MARK: - Calendar parts in a time zone (undefined: the browser's)

/** A zone the browser knows, else undefined (the browser's own) */
export function validZone(tz: unknown): string | undefined {
  if (typeof tz !== "string" || !tz) return undefined;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } catch { return undefined; }
}

type Parts = { y: number; m: number; d: number; h: number; mi: number; wd: number }; // m: 0-11, wd: 0 = Sunday
const formats = new Map<string, Intl.DateTimeFormat>();
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function partsIn(date: Date, tz?: string): Parts {
  if (!tz) return { y: date.getFullYear(), m: date.getMonth(), d: date.getDate(), h: date.getHours(), mi: date.getMinutes(), wd: date.getDay() };
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", weekday: "short",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    formats.set(tz, f);
  }
  const parts = f.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "0";
  return { y: Number(get("year")), m: Number(get("month")) - 1, d: Number(get("day")), h: Number(get("hour")) % 24,
    mi: Number(get("minute")), wd: WEEKDAYS[get("weekday")] ?? 0 };
}

/** The instant that is y-m-d h:mi on the wall clock in tz (m 0-based; overflow
 *  rolls over like new Date). The server's zonedInstant, the app's Foundation
 *  rule on clock-change days (review 2026-12-04-fl40 #1, Fresh list 41 #1):
 *  a time the clocks go back over is its EARLIER occurrence (1:30 AM London on
 *  Oct 25 2026 is 00:30 UTC); a time the clocks skip is, by `gap`, "start"
 *  (default) the moment they changed, the app's date(bySettingHour:) for a time
 *  on a day (2:00 and 2:30 AM Los Angeles on Mar 8 2026 are both 3:00 AM PDT;
 *  midnight changes give the day's first instant), or "shift" read with the
 *  offset from before the change, the app's date(from:) / date(byAdding:) (2:30
 *  AM is 3:30 AM PDT). This took the later occurrence east of UTC and the hour
 *  before a skipped time, so a 2:30 AM dose's log was 30-60 minutes off the
 *  app's. Lord Howe's 30-minute gap isn't matched (the app's bySettingHour jumps
 *  a day there). */
export function dateIn(y: number, m: number, d: number, h: number, mi: number, tz?: string, gap: "start" | "shift" = "start"): Date {
  if (!tz) return new Date(y, m, d, h, mi, 0, 0);
  const wanted = Date.UTC(y, m, d, h, mi);
  const offsetAt = (t: number) => {
    const p = partsIn(new Date(t), tz);
    return Date.UTC(p.y, p.m, p.d, p.h, p.mi) - Math.floor(t / 60000) * 60000;
  };
  // Zones are UTC-12 to UTC+14 and clock changes months apart: at most one in reach
  const before = offsetAt(wanted - 15 * 3600000), after = offsetAt(wanted + 13 * 3600000);
  const fits = (o: number) => offsetAt(wanted - o) === o;
  if (fits(before)) return new Date(wanted - before); // the earlier one in an overlap
  if (fits(after)) return new Date(wanted - after);
  if (gap === "shift") return new Date(wanted - before);
  let lo = wanted - after, hi = wanted - before; // before / after the change
  while (hi - lo > 60000) {
    const mid = lo + Math.floor((hi - lo) / 120000) * 60000;
    if (offsetAt(mid) === before) lo = mid; else hi = mid;
  }
  return new Date(hi);
}

/** A sitter's copy of a pet with no home zone (an older server) reads on the share's zone (`petTimeZone`), as the
 *  app's PetCalendar does, not this browser's (review fl93 e) */
export function withShareZone<T extends { homeTimeZone?: string }>(pet: T, shareZone?: string): T {
  if (validZone(pet.homeTimeZone) || !validZone(shareZone)) return pet;
  return { ...pet, homeTimeZone: validZone(shareZone) };
}

/** Today's date in `tz` (the browser's without one) as a date field's value, yyyy-mm-dd */
export function dayInput(now: Date, tz?: string): string {
  const p = partsIn(now, tz);
  return `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** A birthday from a date field (yyyy-mm-dd), saved at noon on the pet's home calendar (`tz`, its household's zone),
 *  the calendar its age counts in (species.ts, the app's Pet.ageCalendar). Noon in the browser's zone stored the day
 *  before for a browser 12+ hours ahead of the pet's (review fl93 f). Null: not a date. */
export function birthdayAt(value: string, tz?: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  if (mo > 11 || d < 1 || d > new Date(Date.UTC(y, mo + 1, 0)).getUTCDate()) return null;
  const at = dateIn(y, mo, d, 12, 0, tz);
  return isNaN(at.getTime()) ? null : at;
}

/** The app's CalendarStore.nextOccurrence: months for 30/60/90/180/365, else days;
 * counted from the original date, always after now. On the pet's home calendar
 * (`tz`; review 2026-12-02 #11): a monthly reminder for a Denver pet stays on its
 * Denver date in a Los Angeles browser, and the app and the web make the same
 * next copy (same ID either way). Without `tz`, the browser's. */
export function nextOccurrence(date: Date, days: number, now = new Date(), tz?: string): Date {
  const months: Record<number, number> = { 30: 1, 60: 2, 90: 3, 180: 6, 365: 12 };
  const p = partsIn(date, tz);
  const extra = ((date.getTime() % 60000) + 60000) % 60000; // seconds (whole-minute offsets)
  const at = (count: number) => {
    let y = p.y, m = p.m, d = p.d;
    if (months[days]) {
      m += months[days] * count;
      y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      d = Math.min(d, last); // Jan 31 + 1 month = Feb 28, like Calendar
    } else {
      const shifted = new Date(Date.UTC(y, m, d + Math.max(days, 1) * count));
      y = shifted.getUTCFullYear(); m = shifted.getUTCMonth(); d = shifted.getUTCDate();
    }
    return new Date(dateIn(y, m, d, p.h, p.mi, tz, "shift").getTime() + extra); // date(byAdding:)
  };
  let count = 1;
  let next = at(count);
  while (next <= now && count < 5000) next = at(++count);
  return next;
}

/** "Los Angeles time" while this browser is in another zone than the pets' home
 *  (the same offset now counts as the same), else null */
export function awayLabel(zones: (string | undefined)[], now: Date, browserZone?: string): string | null {
  const home = zones.find(Boolean);
  return home ? zoneAwayLabel(home, now, browserZone) : null;
}

/** One pet's "Los Angeles time" while this browser's clock differs from its home zone, else null */
export function zoneAwayLabel(tz: string | undefined, now: Date, browserZone?: string): string | null {
  const offset = (z?: string) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: z, timeZoneName: "longOffset" }).formatToParts(now);
    return p.find((x) => x.type === "timeZoneName")?.value || "";
  };
  if (!tz || offset(tz) === offset(browserZone)) return null;
  return `${tz.split("/").pop()!.replace(/_/g, " ")} time`;
}

/** Today's away note, per pet (review 2026-12-01 #15: it used the first pet's zone
 *  for all). `shared`: every pet keeps the same away label, shown once above the
 *  list; otherwise `perPet` names each away pet's label, shown on its rows. */
export function awayLabels(pets: { id: string; tz?: string }[], now: Date, browserZone?: string):
  { shared: string | null; perPet: Record<string, string> } {
  const perPet: Record<string, string> = {};
  for (const p of pets) {
    const label = zoneAwayLabel(p.tz, now, browserZone);
    if (label) perPet[p.id] = label;
  }
  const labels = pets.map((p) => perPet[p.id] ?? null);
  const shared = labels.length > 0 && labels.every((l) => l !== null && l === labels[0]) ? labels[0] : null;
  return { shared, perPet: shared ? {} : perPet };
}

/** Times in a list that covers several pets, each on its own pet's home clock with Today's away labels, as Next up
 *  (D48 b, list 89 O1: the visit report's "What you did today" wrote every dose in the first pet's zone, so one dose
 *  read 8:00 AM there and 11:00 AM in Next up). `shared`: one label for the list's heading; `times[i]`: "8:00 AM",
 *  with "(Denver time)" after it when the pets' zones differ */
export function petClockTimes(items: { petId: string; time: Date; timeZone?: string }[], now: Date, browserZone?: string):
  { shared: string | null; times: string[] } {
  const away = awayLabels(items.map((it) => ({ id: it.petId, tz: it.timeZone })), now, browserZone);
  const times = items.map((it) => {
    const t = it.time.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(it.timeZone ? { timeZone: it.timeZone } : {}) });
    return away.perPet[it.petId] ? `${t} (${away.perPet[it.petId]})` : t;
  });
  return { shared: away.shared, times };
}

/** "Mon, Dec 1, 9:00 AM" on the pet's home clock (tz undefined: the browser's) */
export function fmtDayTime(d: Date, tz?: string): string {
  const z = tz ? { timeZone: tz } : {};
  return `${d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", ...z })}, ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...z })}`;
}

/** A reminder's due day on the pet's home clock: "Mon, Dec 1, 9:00 AM", or
 *  "Mon, Dec 1 · All day" when it was set at midnight (a date with no time; the
 *  app's AllDayRule, Fresh list 78 #9) instead of "12:00 AM". */
export function fmtDueDay(d: Date, tz?: string): string {
  if (!isAllDay(d, tz)) return fmtDayTime(d, tz);
  return `${d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", ...(tz ? { timeZone: tz } : {}) })} · All day`;
}

/** A reminder set at midnight (pet's zone) has a date and no time */
export function isAllDay(d: Date, tz?: string): boolean {
  const p = partsIn(d, tz);
  return p.h === 0 && p.mi === 0;
}

/** Past due: an all-day reminder only once its day is over (the app's rule) */
export function isPastDue(d: Date, now: Date, tz?: string): boolean {
  return isAllDay(d, tz) ? d < now && !sameDay(d, now, tz) : d < now;
}

/** A date and time input's values ("2026-12-01", "09:00") for d on the pet's home clock */
export function wallInputs(d: Date, tz?: string): { day: string; time: string } {
  const p = partsIn(d, tz);
  const two = (n: number) => String(n).padStart(2, "0");
  return { day: `${p.y}-${two(p.m + 1)}-${two(p.d)}`, time: `${two(p.h)}:${two(p.mi)}` };
}

/** Back from those inputs: that day and time on the pet's home clock, or null */
export function fromWallInputs(day: string, time: string, tz?: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day), t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const at = dateIn(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]), tz);
  return isNaN(at.getTime()) ? null : at;
}

export function startOfDay(d: Date, tz?: string): Date {
  const p = partsIn(d, tz);
  return dateIn(p.y, p.m, p.d, 0, 0, tz);
}

export function sameDay(a: Date, b: Date, tz?: string): boolean {
  const pa = partsIn(a, tz), pb = partsIn(b, tz);
  return pa.y === pb.y && pa.m === pb.m && pa.d === pb.d;
}

/** The app's feeding log ID: one per meal per day ("<item>_2026-11-12") */
/** Noon of that calendar day in the pet's zone (see feedingLogDoc) */
export function feedingDay(d: Date, tz?: string): Date {
  const p = partsIn(d, tz);
  return dateIn(p.y, p.m, p.d, 12, 0, tz);
}

export function feedingLogId(itemId: string, day: Date, tz?: string): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const p = partsIn(day, tz);
  return `${itemId}_${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
}

/** "Breakfast" / "Lunch" / "Dinner", from the time of day */
export function mealName(time: Date, tz?: string): string {
  const h = partsIn(time, tz).h;
  if (h < 11) return "Breakfast";
  if (h < 16) return "Lunch";
  return "Dinner";
}

/** One pet's meals on one day, titled in the order given: two or more with the same
 *  name are numbered in time order, "Breakfast", "Breakfast 2" (D19, review fl61 H4:
 *  Dinner moved to 9:00 AM read as a second "Breakfast"). Only the clock time counts;
 *  two at the same minute keep the order given. The app's MealName.numbered. */
export function numberedMealNames(times: Date[], tz?: string): string[] {
  const minutes = times.map((t) => { const p = partsIn(t, tz); return p.h * 60 + p.mi; });
  const bases = times.map((t) => mealName(t, tz));
  const order = times.map((_, i) => i).sort((a, b) => minutes[a] - minutes[b] || a - b);
  const seen = new Map<string, number>();
  const names = [...bases];
  for (const i of order) {
    const n = (seen.get(bases[i]) || 0) + 1;
    seen.set(bases[i], n);
    if (n > 1) names[i] = `${bases[i]} ${n}`;
  }
  return names;
}

/** A schedule's time of day, on today's date */
export function todayAt(time: Date, now: Date, tz?: string): Date {
  const t = partsIn(time, tz), n = partsIn(now, tz);
  return dateIn(n.y, n.m, n.d, t.h, t.mi, tz);
}

function daysBetween(from: Date, to: Date, tz?: string): number {
  const a = partsIn(from, tz), b = partsIn(to, tz);
  return Math.round((Date.UTC(b.y, b.m, b.d) - Date.UTC(a.y, a.m, a.d)) / 86400000);
}

export type MedicationSchedule = {
  id: string; medicationName?: string; dosage?: string; frequency?: string;
  scheduledTimes?: Stamp[]; startDate?: Stamp; endDate?: Stamp; isActive?: boolean;
  /** The zone the stored times are on (set by the server; `timesZoneRead`: a save not settled yet) */
  timesZone?: string; timesZoneRead?: string;
  /** Read only (`doseLinks`): when each time was put on, `{ at, from? }`, and the times taken off */
  timesAdded?: Record<string, unknown>; timesRemoved?: Record<string, unknown>;
};

/** Whether a medication is due on `now`'s day (same rules as the app and server) */
export function shouldGiveOn(s: MedicationSchedule, now: Date, tz?: string): boolean {
  if (s.isActive === false) return false;
  const start = toDate(s.startDate);
  const end = toDate(s.endDate);
  if (start && daysBetween(start, now, tz) < 0) return false;
  if (end && daysBetween(end, now, tz) > 0) return false;
  const days = start ? daysBetween(start, now, tz) : 0;
  // Another case or spaces around it is the same frequency (" weekly " read as due every
  // day; list 63, review fl62 #i-6), as the app and the server's frequencyOf read it
  switch (typeof s.frequency === "string" ? s.frequency.trim().toLowerCase() : "") {
    case "every other day": return days % 2 === 0;
    case "every 3 days": return days % 3 === 0;
    case "weekly": return days % 7 === 0;
    case "every 2 weeks": return days % 14 === 0;
    case "monthly": {
      if (!start) return true;
      const n = partsIn(now, tz);
      const daysInMonth = new Date(Date.UTC(n.y, n.m + 1, 0)).getUTCDate();
      return n.d === Math.min(partsIn(start, tz).d, daysInMonth);
    }
    default: return true; // Daily, Twice Daily, Three Times Daily
  }
}

/** A meal's days (2026-11-20), in the schedule's `mealDays` keyed by meal id (not on the meal: older
 *  app versions rewrite the meals when they save): { weekdays: [1, 3, 5] } (0 = Sunday) or { every: 2, start: "2026-11-20" }.
 *  Missing or unreadable = every day. Same rule as the app (MealRepeat, Models/FeedingModels.swift)
 *  and the server (functions/feeding-days.js); change all three together. */
export type MealRepeat = { weekdays?: unknown; every?: unknown; start?: unknown } | null | undefined;

function repeatWeekdays(r: MealRepeat): Set<number> | null {
  if (!r || !Array.isArray(r.weekdays)) return null;
  const days = new Set((r.weekdays as unknown[]).filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6));
  return days.size ? days : null;
}

function repeatInterval(r: MealRepeat): { every: number; start: number } | null {
  if (!r || repeatWeekdays(r)) return null;
  const every = Number(r.every);
  const m = typeof r.start === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(r.start) : null;
  if (!Number.isInteger(every) || every < 2 || !m) return null;
  const month = Number(m[2]), day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { every, start: Date.UTC(Number(m[1]), month - 1, day) };
}

/** Is a meal served on that day (the calendar day in tz, else the browser's)? */
export function mealServedOn(r: MealRepeat, date: Date, tz?: string): boolean {
  const days = repeatWeekdays(r);
  const p = partsIn(date, tz);
  if (days) return days.has(p.wd);
  const iv = repeatInterval(r);
  if (iv) {
    const diff = Math.round((Date.UTC(p.y, p.m, p.d) - iv.start) / 86400000);
    return ((diff % iv.every) + iv.every) % iv.every === 0;
  }
  return true;
}

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon, Wed, Fri", "Weekdays", "Every 2 days"; null when it's every day */
export function repeatSummary(r: MealRepeat): string | null {
  const days = repeatWeekdays(r);
  if (days) {
    const key = [...days].sort().join(",");
    if (key === "1,2,3,4,5") return "Weekdays";
    if (key === "0,6") return "Weekends";
    if (days.size === 7) return null;
    return [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => SHORT_DAYS[d]).join(", ");
  }
  const iv = repeatInterval(r);
  return iv ? `Every ${iv.every} days` : null;
}

export type FeedingSchedule = { scheduleItems?: { id: string; time?: Stamp; portion?: string; timesZoneRead?: string }[]; mealDays?: Record<string, MealRepeat>;
  mealMoves?: Record<string, { at?: Stamp; time?: string; from?: Stamp; took?: boolean }>;
  /** When each meal was added (read only, the late rule below) */
  mealAdded?: Record<string, Stamp>;
  /** The zone the stored times are on (set by the server; `timesZoneRead`: a save not settled yet) */
  timesZone?: string; timesZoneRead?: string } | null;
export type FeedingLog = { id: string; scheduleItemId?: string; date?: Stamp; completedAt?: Stamp; completedBy?: string; completedByName?: string; amount?: string; mealTime?: string; pending?: boolean };
export type MedicationLog = { id: string; scheduleId?: string; scheduledTime?: Stamp; actualTime?: Stamp; ownerId?: string; givenBy?: string; notes?: string; wasGiven?: boolean; changedBy?: string; changedAt?: Stamp; pending?: boolean;
  /** Blood glucose taken with the dose, mg/dL (MedicationLog.glucose in the app) */
  glucose?: number | null; medicationName?: string; dosage?: string };

export type PetDay = {
  petId: string; petName: string;
  /** pets/{id}.homeTimeZone: the pet's days and times (undefined: the browser's zone) */
  timeZone?: string | null;
  feeding: FeedingSchedule; feedingLogs: FeedingLog[];
  medications: MedicationSchedule[]; medicationLogs: MedicationLog[];
};

/** Who logged a dose: the app keeps the user in ownerId; link check-offs say "Given by Name (sitter link)" */
function doseBy(log: MedicationLog, names: Record<string, string>): string {
  const m = /^Given by (.+?) \(sitter link\)$/.exec(log.notes || "");
  if (m) return m[1];
  const uid = log.ownerId || "";
  return names[uid] || "Someone";
}

/** Who the row names: whoever last changed the dose ("Didn't Give It" / "Given
 *  After All", which keep the log its giver's), else who logged it. An owner
 *  marking a sitter's dose not given read "Skipped by" the sitter (hand-check 17). */
function doseShownBy(log: MedicationLog, names: Record<string, string>): string {
  return (log.changedBy && names[log.changedBy]) || doseBy(log, names);
}

/** The times each of a day's dose times had earlier that day, as the app's
 *  `MedicationSchedule.pairingLinks` and the server's `doseLinks` (list 62 O5): the
 *  old time of the move (`timesAdded.<HHmm>.from`), the time taken off in the same
 *  save (a save's new and removed times share its `at` and pair in clock order),
 *  and, for a dose moved after it was missed, the times taken off that day after
 *  the miss. A log at one of them is that dose's (`logsForSlot`). A stamp saved as
 *  a bare time isn't read. A move saved since 2026-12-09 names its old key (`fromKey`), and
 *  a removal note the key its time had been moved from that day: the times a dose had are
 *  followed back through them (list 63 O1, review fl62 #i-3). A time moved there and then
 *  taken off keeps its times too (`.gone(day)`): a log at one of them is that dose's, so
 *  no listed time's (7 AM given, moved to 8 AM, 8 AM removed: the 7 AM log no longer
 *  marks a 10:30 dose given). Returns (slot) => Date[], with `.gone(on)`. */
export type DoseLinks = ((slot: Date) => Date[]) & { gone?: (on: Date) => { time: Date; links: Date[] }[] };
const NO_LINKS: DoseLinks = Object.assign(() => [], { gone: () => [] });
export function doseLinks(med: Pick<MedicationSchedule, "timesAdded" | "timesRemoved" | "scheduledTimes" | "timesZone" | "timesZoneRead">, tz?: string): DoseLinks {
  type Note = { at: Date; from: Date | null; fromKey: string | null };
  const read = (map: unknown) => {
    const out: Record<string, Note> = {};
    if (!map || typeof map !== "object" || Array.isArray(map)) return out;
    for (const [key, v] of Object.entries(map as Record<string, unknown>)) {
      const o = v && typeof v === "object" && !(v instanceof Date) && typeof (v as { toDate?: unknown }).toDate !== "function"
        ? v as { at?: Stamp; from?: Stamp; fromKey?: unknown } : null;
      const at = o ? toDate(o.at) : null;
      const fromKey = o && typeof o.fromKey === "string" && /^([01]\d|2[0-3])[0-5]\d$/.test(o.fromKey) ? o.fromKey : null;
      if (at && /^([01]\d|2[0-3])[0-5]\d$/.test(key)) out[key] = { at, from: toDate(o!.from), fromKey }; // the key too (review fl64 i-2), as the app
    }
    return out;
  };
  const added = read(med.timesAdded);
  const removed = read(med.timesRemoved);
  if (!Object.keys(added).length && !Object.keys(removed).length) return NO_LINKS;
  const minute = (d: Date) => Math.floor(d.getTime() / 60000);
  const pad = (n: number) => String(n).padStart(2, "0");
  // The keys of the times listed now, on the schedule's clock (as Today lists them). Put back
  // means a stamp AND listed, as the app's pairingLinks and the server (list 66 #4, review fl65
  // ii-2: a stamp left on a time taken off read as put back, so its chain held no log and a
  // 7:30 log marked 10:00, a missed 6:00, given). No list (none is stored without one): the stamps
  const listed = Array.isArray(med.scheduledTimes)
    ? new Set(med.scheduledTimes.map(toDate).filter((t): t is Date => !!t).map((t) => {
      const p = partsIn(mealClockTime(t, med, tz), tz);
      return `${pad(p.h)}${pad(p.mi)}`;
    }))
    : null;
  const isListed = (k: string) => (listed ? listed.has(k) : !!added[k]);
  const putBack = (k: string) => !!added[k] && isListed(k);
  const moment = (key: string, on: Date) => {
    const p = partsIn(on, tz);
    return dateIn(p.y, p.m, p.d, Number(key.slice(0, 2)), Number(key.slice(2)), tz);
  };
  // The times a dose had that day, from the key it was moved from back through the removal notes
  // (`since`: when the step that named `start` was written. A note written after the step before it is another dose's: one note is kept per
  // key, and a later stay of another dose at that key writes over it (review fl63 i-1:
  // D 7:00 missed, moved to 9:30 and on to 10:00; E 8:00 given, moved to 9:30 and on to
  // 10:30: D's chain read E's 8:00 and took its log))
  const chain = (start: string | null, on: Date, since: Date): Date[] => {
    const times: Date[] = [], seen = new Set<string>();
    let bound = since;
    for (let key = start; key && !seen.has(key);) {
      seen.add(key);
      times.push(moment(key, on));
      const note: Note | undefined = removed[key];
      if (!note || !sameDay(note.at, on, tz) || note.at.getTime() > bound.getTime()) break;
      key = note.fromKey;
      bound = note.at;
    }
    return times;
  };
  // A time's own old times: the move's `from` and, with its old key, the chain of moves;
  // else (a stamp with no old key, a move that kept none) the time taken off in the same
  // save (review fl62 #i-3)
  const direct = (key: string): Date[] => {
    const stamp = added[key];
    const own = stamp.from ? [stamp.from] : [];
    if (stamp.fromKey) return [...own, ...chain(stamp.fromKey, stamp.at, stamp.at).filter((t) => !own.some((o) => minute(o) === minute(t)))];
    if (stamp.from) return own;
    const news = Object.keys(added).filter((k) => added[k].at.getTime() === stamp.at.getTime()).sort();
    const olds = Object.keys(removed).filter((k) => removed[k].at.getTime() === stamp.at.getTime()).sort();
    const index = news.indexOf(key);
    return index >= 0 && index < olds.length ? [moment(olds[index], stamp.at)] : [];
  };
  // Each time taken off that day and not put back, with the times it had: those not listed
  // (`.gone`), and those listed again without a stamp, which hold their chain's log as the
  // app does (list 66 #4, review fl65 ii-1 option (b): dropped here, a 7:30 log moved to
  // 8:00 marked 10:00, a missed 6:00, given)
  // A listed one its dose moved on from that day holds nothing: the chain is that row's (review fl66 i-1: 0700 -> 0800
  // -> 0900 with 0800 listed again, a 7:00 log went to 8:00 and the given 9:00 read open)
  const movedOn = (k: string, on: Date) => isListed(k) && Object.values(added).some((s) => s.fromKey === k && sameDay(s.at, on, tz));
  const held = (on: Date) => Object.keys(removed)
    .filter((k) => !putBack(k) && removed[k].fromKey && sameDay(removed[k].at, on, tz) && !movedOn(k, on))
    .map((k) => ({ key: k, time: moment(k, on), links: chain(removed[k].fromKey, on, removed[k].at) }));
  const gone = (on: Date) => held(on).filter((g) => !isListed(g.key)).map(({ time, links }) => ({ time, links }));
  const links = (slot: Date) => {
    const p = partsIn(slot, tz);
    const key = `${pad(p.h)}${pad(p.mi)}`;
    const stamp = added[key];
    if (!stamp) return held(slot).filter((g) => g.key === key).flatMap((g) => g.links).filter((t) => sameDay(t, slot, tz));
    if (!sameDay(stamp.at, slot, tz)) return [];
    const links = direct(key);
    // Another time's old time is that dose's, not one this dose had in between (review fl62 #i-1)
    const others = [...Object.keys(added).filter((k) => k !== key && putBack(k) && sameDay(added[k].at, slot, tz)).flatMap(direct),
      ...held(slot).flatMap((g) => g.links)].map(minute);
    const from = stamp.from;
    if (from && from < stamp.at) {
      for (const [k, note] of Object.entries(removed)) {
        // A time put back on the medication keeps its note for a chain through it (review fl63 i-4): a row again, not a time in between
        if (putBack(k) || !sameDay(note.at, stamp.at, tz) || !(note.at > from)) continue;
        if (note.from && minute(note.from) !== minute(from)) continue;
        const time = moment(k, stamp.at);
        if (minute(time) !== minute(from) && !others.includes(minute(time))) links.push(time);
      }
    }
    return links.filter((t) => sameDay(t, slot, tz));
  };
  return Object.assign(links, { gone });
}

/** The logs that count for one dose time, the same as the app's MedicationLog.forSlot
 *  (and the server's logsForDoses): logs scheduled in that hour; otherwise a log
 *  whose time is no longer on the schedule (the time was moved after it was given)
 *  goes to the time it was moved to (`links`, `doseLinks`; never to another time,
 *  list 62 O5: 8:00 AM missed, moved to 7:00 PM, given, then moved to 11:00 PM read
 *  the 8:00 PM dose given), else to the nearest open time within 4 hours, on the same day. */
export function logsForSlot(slot: Date, slots: Date[], logs: MedicationLog[], tz?: string,
  links: DoseLinks = NO_LINKS): MedicationLog[] {
  const at = (l: MedicationLog) => toDate(l.scheduledTime)!;
  const sameHour = (a: Date, b: Date) => sameDay(a, b, tz) && partsIn(a, tz).h === partsIn(b, tz).h;
  // A log at the minute of a time a dose had earlier today (and of no time listed)
  // is that dose's, even in another time's hour (review fl62 #i-2)
  const minute = (d: Date) => Math.floor(d.getTime() / 60000);
  // A dose moved and then taken off that day keeps the times it had (`.gone`, list 63 O1)
  const gone = (links.gone?.(slot) || []).filter((g) => !slots.some((s) => minute(s) === minute(g.time))).map((g) => g.links);
  const linkMinutes = new Set([...slots.flatMap((s) => links(s)), ...gone.flat()].map(minute));
  const linked = (l: MedicationLog) => linkMinutes.has(minute(at(l))) && !slots.some((s) => minute(s) === minute(at(l)));
  const own = logs.filter((l) => !linked(l));
  const matched = own.filter((l) => sameHour(at(l), slot));
  if (matched.length) return matched;
  const open = slots.filter((s) => !own.some((l) => sameHour(at(l), s)));
  const orphans = logs.filter((l) => sameDay(at(l), slot, tz) && (linked(l) || !slots.some((s) => sameHour(at(l), s))))
    .sort((a, b) => at(a).getTime() - at(b).getTime());
  const mine: MedicationLog[] = [];
  // A log at a time the dose had earlier that day counts for it however far it was
  // moved (D18, review fl61 H2: 8:00 given, moved to 9:00 PM read "0 of 3 done");
  // any other stray only within 4 hours (D17)
  const take = (l: MedicationLog, among: Date[], window = 4 * 3600 * 1000) => {
    const distance = (s: Date) => Math.abs(s.getTime() - at(l).getTime());
    let nearest: Date | null = null;
    for (const s of among) if (!nearest || distance(s) < distance(nearest)) nearest = s;
    if (!nearest || distance(nearest) > window) return;
    open.splice(open.indexOf(nearest), 1);
    if (nearest.getTime() === slot.getTime()) mine.push(l);
  };
  const rest: MedicationLog[] = [];
  for (const l of orphans) {
    const own = slots.filter((s) => links(s).some((t) => sameHour(t, at(l))));
    const held = gone.some((ts) => ts.some((t) => sameHour(t, at(l))));
    if (own.length || held) take(l, open.filter((s) => own.includes(s)), Infinity);
    else rest.push(l);
  }
  for (const l of rest) take(l, open);
  return mine;
}

export function tasksFor(day: PetDay, now: Date, names: Record<string, string>): TodayTask[] {
  const tasks: TodayTask[] = [];
  const tz = validZone(day.timeZone);
  const todayId = (itemId: string) => feedingLogId(itemId, now, tz);
  for (const item of day.feeding?.scheduleItems || []) {
    const t = toDate(item.time);
    if (!t || !mealServedOn(day.feeding?.mealDays?.[item.id], now, tz)) continue; // a meal's day off
    const time = todayAt(mealClockTime(t, day.feeding, tz, item), now, tz);
    // Today's log for this meal as it is now: by its ID (the pet's day, the same
    // on every phone and the server; `_HHmm_` IDs are check-offs saved after a
    // move), else by its date in the pet's zone (logs dated at another zone's
    // noon). Made at another time than the meal's current one: doesn't count
    // (Fresh list 34 #6; the app's MealLogReport.log(_:makesDone:))
    const mt = mealTimeText(t, mealClockZone(day.feeding, item) || tz);
    const plainId = todayId(item.id);
    const dated = /_\d{4}-\d{2}-\d{2}$/;
    const mine = day.feedingLogs.filter((l) => l.scheduleItemId === item.id && (l.id === plainId ||
      (l.id.startsWith(`${item.id}_`) && l.id.endsWith(plainId.slice(-11)) && dated.test(l.id)) ||
      (toDate(l.date) && sameDay(toDate(l.date)!, now, tz) && !dated.test(l.id))));
    const moved = mealMoveOf(day.feeding, item.id);
    const log = mine.find((l) => logIsForMeal(l, item.id, mt, moved));
    const held = day.feedingLogs.find((l) => l.id === plainId && l.scheduleItemId === item.id) || null;
    const earlier = log ? null : earlierCheckOff(mine, item.id, mt, moved);
    tasks.push({
      key: `${day.petId}-feed-${item.id}`, kind: "feeding", petId: day.petId, petName: day.petName, timeZone: tz,
      itemId: item.id, title: mealName(time, tz), detail: (item.portion || "").trim(), time, mealTime: mt, held: log ? null : held,
      fedBeforeMove: earlier ? fedBeforeMoveText(earlier, time, tz) : null,
      ...(() => {
        const stamps = mealLateStamps(day.feeding, item.id, mt, time, tz);
        return { lateAt: lateMoment(time, null, stamps, now, tz, !!earlier), lateSince: countedFrom(time, stamps, now) };
      })(),
      done: log ? {
        by: log.completedByName || "Someone", at: toDate(log.completedAt) || time,
        amount: log.amount === "some" || log.amount === "none" ? log.amount : "all",
        logId: log.id, byUserId: log.completedBy || "", pending: log.pending === true,
      } : null,
    });
  }
  // Two meals with the same name today are numbered ("Breakfast 2", D19)
  const meals = tasks.filter((t) => t.kind === "feeding");
  numberedMealNames(meals.map((t) => t.time), tz).forEach((name, i) => { meals[i].title = name; });
  for (const med of day.medications) {
    if (!shouldGiveOn(med, now, tz)) continue;
    // On the schedule's clock (doseClockTime), like meals
    const slots = (med.scheduledTimes || []).map(toDate).filter((t): t is Date => !!t).map((t) => todayAt(mealClockTime(t, med, tz), now, tz));
    // Today's doses' logs for this medication: by the dose's own day, like the
    // app's todaysLogs and the server (Fresh list 15 O5: by when it was given,
    // today's 12 AM dose given at 11:55 PM read "not given" here). Read on the
    // pet's clock (doseLogsOnPetClock)
    const medLogs = doseLogsOnPetClock(day.medicationLogs, med, now, tz).filter((l) => {
      const due = toDate(l.scheduledTime);
      return l.scheduleId === med.id && due && sameDay(due, now, tz);
    });
    const links = doseLinks(med, tz);
    // For the late rule: all of this medication's logs loaded, on the pet's clock (the app's handledLateStamps)
    const lateLogs = doseLogsOnPetClock(day.medicationLogs, med, now, tz).filter((l) => l.scheduleId === med.id);
    for (const time of slots) {
      // Like the app (MedicationLog.forSlot) and the server (logsForDoses): a log
      // for this time, or one made before the time was moved (2026-11-29 review #2:
      // the 8 AM dose moved to 10 AM after it was given read "not given" here)
      const mine = logsForSlot(time, slots, medLogs, tz, links);
      const log = mine.find((l) => l.wasGiven !== false) || mine[0];
      const late = doseLate(med, time, lateLogs, slots, now, tz);
      tasks.push({
        key: `${day.petId}-med-${med.id}-${time.getTime()}`, kind: "medication", petId: day.petId, petName: day.petName, timeZone: tz,
        itemId: med.id, title: med.medicationName || "Medication", detail: (med.dosage || "").trim(), time,
        ...(doseLogTime(time, med, tz).getTime() !== time.getTime() ? { logTime: doseLogTime(time, med, tz) } : {}),
        lateAt: late.lateAt, lateSince: late.since,
        ...(pauseCovering(med as LateMedication, time) ? { dueWhilePaused: true } : {}),
        done: log ? {
          by: doseShownBy(log, names),
          // A skipped dose: when it was marked not given, if known
          at: (log.wasGiven === false && toDate(log.changedAt)) || toDate(log.actualTime) || time, amount: "all", logId: log.id,
          byUserId: log.ownerId || "", pending: log.pending === true, skipped: log.wasGiven === false,
          ...(typeof log.glucose === "number" ? { glucose: log.glucose } : {}),
        } : null,
      });
    }
  }
  return tasks;
}

// MARK: - What a check-off saves (the same fields as the app; see firestore.rules)

/** Whether a check-off makes the meal done today: the same meal, and made at the
 *  meal's current time. Logs without a time (older apps, earlier versions here) count
 *  by meal (the server's logIsForMeal in feeding-days.js) */
export function logIsForMeal(log: { scheduleItemId?: string; mealTime?: string; completedAt?: Stamp } | null | undefined, itemId: string,
  mealTime?: string, moved?: MealMove | null): boolean {
  if (!log || log.scheduleItemId !== itemId) return false;
  return typeof log.mealTime !== "string" || !mealTime || log.mealTime === mealTime ||
    // Made after the meal moved to its time now, on a copy that hadn't seen the
    // move (a phone offline, a page left open; review fl34 #2): for this meal
    (!!moved && moved.time === mealTime && (toDate(log.completedAt)?.getTime() ?? 0) >= moved.at.getTime());
}

/** A meal's last move to another time: when, and to which "HH:mm" on the pet's clock
 *  (the schedule's `mealMoves`, written by the app and the care editor here; the
 *  server's mealMoveOf in feeding-days.js). Null when not recorded or unreadable */
export type MealMove = { at: Date; time: string };
export function mealMoveOf(schedule: FeedingSchedule | undefined, itemId: string): MealMove | null {
  const m = schedule?.mealMoves?.[itemId];
  const at = m ? toDate(m.at) : null;
  return at && typeof m?.time === "string" ? { at, time: m.time } : null;
}

/** Today's check-off of a meal made before it was moved to another time (review fl34
 *  #1; the app's MealLogReport.earlierCheckOff, the server's earlierCheckOff in
 *  feeding-days.js): the meal stays due, but its row says so. `todayLogs` are this
 *  meal's logs of today; null once one makes the meal done; else the latest */
export function earlierCheckOff<T extends { scheduleItemId?: string; mealTime?: string; completedAt?: Stamp }>(todayLogs: T[], itemId: string,
  mealTime?: string, moved?: MealMove | null): T | null {
  if (!mealTime) return null;
  const mine = todayLogs.filter((l) => l.scheduleItemId === itemId);
  if (mine.some((l) => logIsForMeal(l, itemId, mealTime, moved))) return null;
  const ms = (l: T) => toDate(l.completedAt)?.getTime() ?? 0;
  return mine.reduce<T | null>((best, l) => (!best || ms(l) > ms(best) ? l : best), null);
}

/** "Fed at 7:02 AM, before it moved to 8:00 AM", on the pet's clock */
export function fedBeforeMoveText(log: { completedAt?: Stamp; amount?: string }, mealAt: Date, tz?: string): string | null {
  const at = toDate(log.completedAt);
  if (!at) return null;
  const zone = validZone(tz);
  const t = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(zone ? { timeZone: zone } : {}) });
  return log.amount === "none"
    ? `Checked off at ${t(at)} (didn't eat), before it moved to ${t(mealAt)}`
    : `Fed at ${t(at)}, before it moved to ${t(mealAt)}`;
}

/** A new check-off's ID: meal_YYYY-MM-DD, or meal_HHmm_YYYY-MM-DD when the log under
 *  the plain ID was made at another time (the app's MealLogReport.checkOffId) */
export function checkOffIdFor(baseId: string, itemId: string, mealTime: string | undefined, held?: { mealTime?: string } | null): string {
  if (!mealTime || !held || typeof held.mealTime !== "string" || held.mealTime === mealTime) return baseId;
  return `${itemId}_${mealTime.replace(":", "")}${baseId.slice(-11)}`;
}

/** The zone the schedule's times were written for (review fl34 #4): the pet doc's
 *  home zone changes a moment before the server moves the times to the same clock
 *  time there, and read in the new zone meanwhile a 07:00 meal said "08:00".
 *  A meal's own mark first (`item.timesZoneRead`, fl36 #7): an offline additions
 *  save marks each meal it adds with the zone it was picked in, until the server
 *  puts it on the list's clock and removes the mark.
 *  The app's FeedingScheduleItem.clockZone, the server's scheduleMeals clockZone. */
export function mealClockZone(schedule: { timesZone?: unknown; timesZoneRead?: unknown } | null | undefined,
  item?: { timesZoneRead?: unknown } | null): string | undefined {
  return validZone(item?.timesZoneRead) || validZone(schedule?.timesZoneRead) || validZone(schedule?.timesZone);
}

/** A meal's time to read on the pet's clock (`tz`): its stored instant moved to the
 *  same clock time (and date) in `tz` from the zone it was written for
 *  (mealClockZone). Every time shown and every due check reads the meal from this
 *  (Fresh list 36 #6): between the pet's home zone changing and the server moving
 *  the schedule, a 7:00 AM Los Angeles meal read in New York said 10:00 AM, then
 *  snapped back. The app's FeedingScheduleItem.clockTime(in:). */
export function mealClockTime(time: Date, schedule: { timesZone?: unknown; timesZoneRead?: unknown } | null | undefined, tz?: string,
  item?: { timesZoneRead?: unknown } | null): Date {
  const clock = mealClockZone(schedule, item);
  const to = validZone(tz);
  if (!clock || !to || clock === to) return time;
  const p = partsIn(time, clock);
  return dateIn(p.y, p.m, p.d, p.h, p.mi, to, "shift");
}

/** Doses (fl36 follow-up), the meal rule: a medication's stored times are read on
 *  the clock of the zone they were written for (mealClockTime with the schedule's
 *  timesZoneRead / timesZone), so between a home-zone move and the server moving
 *  the schedule an 8 AM Los Angeles dose reads 8 AM in New York, not 11 AM. Its
 *  log is written on the schedule's clock (`doseLogTime`, the app's
 *  MedicationSchedule.logTime): keepClockTimes then moves it with the schedule,
 *  and its ID is the one the app and the link page give that dose. */
export function doseLogTime(due: Date, med: { timesZone?: unknown; timesZoneRead?: unknown }, tz?: string): Date {
  const clock = mealClockZone(med);
  const from = validZone(tz);
  if (!clock || !from || clock === from) return due;
  const p = partsIn(due, from);
  return dateIn(p.y, p.m, p.d, p.h, p.mi, clock, "shift");
}

/** A medication's logs with each scheduledTime on the pet's clock: during a move,
 *  those keepClockTimes will move with the schedule (from the day before today,
 *  its logsSince) are read at the same clock time (the app's MedicationLog.onPetClock).
 *  A log at one of today's doses' log times reads as that dose's listed time: read
 *  back, a dose whose clock time the old zone skips that day lands an hour late, on
 *  another row's hour (review 2026-12-04-fl41 #2, Fresh list 42 #1; the app's
 *  dueTime(ofLogTime:)). */
export function doseLogsOnPetClock<L extends MedicationLog>(logs: L[], med: MedicationSchedule, now: Date, tz?: string): L[] {
  const clock = mealClockZone(med);
  const to = validZone(tz);
  if (!clock || !to || clock === to) return logs;
  const since = Math.min(dayStart(now, to), dayStart(now, clock)) - 86400000;
  // Today's and yesterday's doses, like the app: a log of last night's dose written
  // past midnight (the old clock skips the hour before it) is still last night's (review fl42)
  const listed = new Map<number, Date>();
  const p = partsIn(now, to);
  for (const day of [now, dateIn(p.y, p.m, p.d - 1, 12, 0, to)]) {
    if (!shouldGiveOn(med, day, to)) continue;
    for (const t of (med.scheduledTimes || []).map(toDate)) {
      if (!t) continue;
      const due = todayAt(mealClockTime(t, med, to), day, to);
      const key = doseLogTime(due, med, to).getTime();
      if (!listed.has(key)) listed.set(key, due);
    }
  }
  return logs.map((l) => {
    const t = toDate(l.scheduledTime);
    if (l.scheduleId !== med.id || !t || t.getTime() < since) return l;
    return { ...l, scheduledTime: listed.get(t.getTime()) || mealClockTime(t, med, to) };
  });
}

function dayStart(now: Date, zone: string): number {
  const p = partsIn(now, zone);
  return dateIn(p.y, p.m, p.d, 0, 0, zone).getTime();
}

/** "07:30": a meal's time of day on the pet's home clock (the app's FeedingLogEntry.mealTimeText) */
export function mealTimeText(time: Date, tz?: string): string {
  const p = partsIn(time, validZone(tz));
  return `${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`;
}

/** pets/{petId}/feedingLogs/{id}: one per meal per day. `meal`: the meal as it is
 *  now (its "HH:mm" and portion), saved as mealTime / mealPortion so the Sit Report
 *  can still list this check-off once the meal is removed or retimed (app:
 *  FeedingLogEntry.describeMeal; rules: validMealLabel) */
export function feedingLogDoc(petId: string, itemId: string, uid: string, name: string, now: Date, amount: FeedingAmount, rowTime: Date = now, tz?: string,
  meal?: { time?: string; portion?: string }, held?: { mealTime?: string } | null) {
  // The day of the row tapped, not of the tap (a page left open past midnight).
  // Stored at noon of the pet's day (its home zone), like the app
  // (FeedingStore.feedingDay) and the server: at midnight, a co-owner in another
  // time zone read it as the day before.
  const zone = validZone(tz);
  const day = feedingDay(rowTime, zone);
  const id = checkOffIdFor(feedingLogId(itemId, day, zone), itemId,
    meal?.time && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(meal.time) ? meal.time : undefined, held);
  return {
    id,
    data: {
      id, petId, scheduleItemId: itemId, completedAt: now, completedBy: uid, completedByName: name, date: day,
      ...(amount !== "all" ? { amount } : {}),
      ...(meal?.time && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(meal.time) ? { mealTime: meal.time } : {}),
      ...(meal?.portion?.trim() ? { mealPortion: meal.portion.trim().slice(0, 200) } : {}),
      // Where it was checked off (firestore.rules validVia; weekly metrics)
      via: "web",
    },
  };
}

/** One ID per scheduled dose, the same as the app's (MedicationLog.slotId): the
 *  same dose checked off in the app and here can't make two logs (the second is
 *  refused as an overwrite). */
export function doseLogId(scheduleId: string, due: Date): string {
  return `${scheduleId}-${Math.floor(due.getTime() / 1000)}`;
}

/** pets/{petId}/medicationLogs/{id}: the app keeps who gave it in "ownerId".
 *  `glucose`: a blood glucose reading taken with it, mg/dL, already checked (parseGlucose:
 *  10–1000, what the rules' validGlucose takes); left out when there is none, like the app. */
export function medicationLogDoc(petId: string, scheduleId: string, name: string, dosage: string, due: Date, uid: string, now: Date, id: string,
  glucose: number | null = null) {
  return {
    id,
    data: {
      id, ownerId: uid, petId, scheduleId, medicationName: name, dosage,
      scheduledTime: due, actualTime: now, wasGiven: true, notes: "", via: "web",
      ...(glucose !== null ? { glucose } : {}),
    },
  };
}

// MARK: - Changing a logged dose (Fresh list 15 O4, like the app's LoggedDoseMenu)

/** Owners and co-owners change any dose log for their pet; anyone else (a
 *  sitter) only one they logged. firestore.rules says the same. */
export function mayChangeDose(done: Pick<Done, "byUserId"> | null, uid: string, ownsPet: boolean): boolean {
  return !!done && (ownsPet || (!!uid && done.byUserId === uid));
}

/** "Didn't Give It (Skipped)" (given false) / "Given After All" (given true): the
 *  log stays (its ID is the dose's), only whether it was given changes, with who
 *  changed it; given now also moves the time given to now (MedicationStore.setGiven).
 *  The caller adds changedAt as the server's time. "Not Given Yet" removes the log. */
export function doseChangeFields(given: boolean, uid: string, now: Date) {
  return { wasGiven: given, changedBy: uid, ...(given ? { actualTime: now } : {}) };
}

// MARK: - The late rule
//
// When a meal or dose on Today reads "Overdue" (list 75 #6, web review #2): the app's
// LateRule (PetBindr/LateRule.swift), ported from the server's copy that the sitter link
// page /s shows (functions/src/shared.js, "THE LATE RULE": doseLate and the late* helpers).
// Every name below is the app's. The dose cases the app, the server and this page all run
// are in PetBindr tests/late-rule-cases.json (scripts/late-rule-web-test.mts here). Here in today.ts, not
// a file of its own: these files run in node tests on their own (no imports between them).
//
// A missed dose is never hidden: a stamp that can't be read, or one written by a clock far
// ahead, says nothing, and the row can be late. The rule only ever excuses a row whose time
// had passed when it was put there (a meal added at 10 PM for 8:00 AM), or moves the moment
// it counts from to an earlier, missed time.
// Times are compared on the pet's clock (`tz`; undefined: this browser's), as the app's calendars.

/** How far ahead of this clock a stamp may read and still count (LateRule.stampSlack) */
export const LATE_STAMP_SLACK_MS = 120 * 1000;

/** LateRule.Stamps */
export type LateStamps = {
  addedAt: Date | null; timeSetAt: Date | null; movedFrom: Date | null; onMoveDay: boolean; oldTimeThatDay: Date | null;
};
const NO_STAMPS: LateStamps = { addedAt: null, timeSetAt: null, movedFrom: null, onMoveDay: false, oldTimeThatDay: null };

type Clock = ReturnType<typeof lateClock>;

/** The app's calendar helpers on the pet's clock */
function lateClock(tz?: string) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const hourOf = (d: Date) => { const p = partsIn(d, tz); return `${p.y}-${p.m}-${p.d}-${p.h}`; };
  const timeKey = (d: Date) => { const p = partsIn(d, tz); return `${pad(p.h)}${pad(p.mi)}`; };
  const moment = (key: string, on: Date): Date | null => {
    if (!/^([01]\d|2[0-3])[0-5]\d$/.test(key)) return null;
    const p = partsIn(on, tz);
    return dateIn(p.y, p.m, p.d, Number(key.slice(0, 2)), Number(key.slice(2)), tz);
  };
  return {
    timeKey, moment,
    sameDay: (a: Date, b: Date) => sameDay(a, b, tz),
    sameHour: (a: Date, b: Date) => hourOf(a) === hourOf(b),
    sameRow: (a: Date, b: Date) => Math.floor(a.getTime() / 60000) === Math.floor(b.getTime() / 60000),
    sameClock: (m: Date, on: Date) => moment(timeKey(m), on),
    // LateRule.timeSetReach: the same clock time the next day. A calendar day, not 24 hours
    // (review fl59 #10): 23 or 25 the day the clocks change
    timeSetReach: (m: Date) => {
      const p = partsIn(m, tz);
      return plusMs(dateIn(p.y, p.m, p.d + 1, p.h, p.mi, tz, "shift"), ((m.getTime() % 60000) + 60000) % 60000);
    },
  };
}

const lt = (a: Date, b: Date) => a.getTime() < b.getTime();
const le = (a: Date, b: Date) => a.getTime() <= b.getTime();
const plusMs = (d: Date, ms: number) => new Date(d.getTime() + ms);
const absMs = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime());
const nearestTo = (list: Date[], t: Date) => list.reduce<Date | null>((best, s) => (best === null || absMs(s, t) < absMs(best, t) ? s : best), null);

/** LateRule.addedAfterItsTime */
function addedAfterItsTime(time: Date, s: LateStamps, now: Date, clock: Clock): boolean {
  const latest = plusMs(now, LATE_STAMP_SLACK_MS);
  if (s.addedAt && le(s.addedAt, latest) && lt(time, s.addedAt)) return true;
  const set = s.timeSetAt;
  if (set && le(set, latest) && lt(time, set) && le(set, clock.timeSetReach(time))) {
    return s.onMoveDay ? missedBeforeMove(s, now) === null : missedDayBefore(s, now) === null;
  }
  return false;
}

/** LateRule.missedDayBefore */
function missedDayBefore(s: LateStamps, now: Date): Date | null {
  const latest = plusMs(now, LATE_STAMP_SLACK_MS);
  const set = s.timeSetAt, old = s.oldTimeThatDay;
  if (s.onMoveDay || !set || !old || !le(set, latest) || !lt(old, set)) return null;
  if (s.addedAt && le(s.addedAt, latest) && lt(old, s.addedAt)) return null;
  return old;
}

/** LateRule.missedBeforeMove */
function missedBeforeMove(s: LateStamps, now: Date): Date | null {
  const latest = plusMs(now, LATE_STAMP_SLACK_MS);
  const set = s.timeSetAt, from = s.movedFrom;
  if (!set || !from || !lt(from, le(set, latest) ? set : now)) return null;
  if (s.addedAt && le(s.addedAt, latest) && lt(from, s.addedAt)) return null;
  return from;
}

/** LateRule.excusedUntil */
function excusedUntil(time: Date, s: LateStamps, now: Date): Date | null {
  const latest = plusMs(now, LATE_STAMP_SLACK_MS);
  const set = s.timeSetAt, from = s.movedFrom;
  if (!s.onMoveDay || !set || !from || !le(set, latest) || !lt(time, set) || lt(from, set)) return null;
  if (s.addedAt && le(s.addedAt, latest) && lt(from, s.addedAt)) return null;
  return from;
}

/** LateRule.countedFrom: the moment a row counts from (the "Overdue since" time) */
export function countedFrom(time: Date, s: LateStamps, now: Date): Date {
  if (!s.onMoveDay) return time;
  const from = missedBeforeMove(s, now);
  if (from) return lt(from, time) ? from : time;
  return excusedUntil(time, s, now) || time;
}

/** LateRule.lateMoment: when a row not done turns late; null: not late that day (checked
 *  off before it was moved, or its time had passed when it was put there) */
export function lateMoment(time: Date, lateAt: Date | null, s: LateStamps, now: Date, tz?: string, checkedOffBeforeMove = false): Date | null {
  if (checkedOffBeforeMove) return null;
  const from = countedFrom(time, s, now);
  if (from.getTime() === time.getTime() && addedAfterItsTime(time, s, now, lateClock(tz))) return null;
  return new Date((lateAt || time).getTime() + (from.getTime() - time.getTime()));
}

/** LateRule.hasOwnLog */
function hasOwnLog(old: Date, logTimes: Date[], slots: Date[], clock: Clock): boolean {
  const { sameHour, sameRow } = clock;
  const logs = logTimes.filter((l) => sameHour(l, old));
  const rivals = slots.filter((s) => sameHour(s, old) && !sameRow(s, old));
  if (!rivals.length) return logs.length > 0;
  let free = rivals.filter((r) => !logs.some((l) => sameRow(l, r)));
  const mine = logs.filter((l) => !rivals.some((r) => sameRow(r, l))).sort((a, b) => absMs(a, old) - absMs(b, old));
  for (const log of mine) {
    const nearest = nearestTo(free, log);
    if (!nearest || absMs(nearest, log) > absMs(log, old)) return true;
    free = free.filter((f) => f.getTime() !== nearest.getTime());
  }
  return false;
}

type Other = { due: Date; from: Date };

/** LateRule.droppingHandledMove */
function droppingHandledMove(s: LateStamps, { due, logTimes, slots, moved = null, between = [], others = [] }:
  { due: Date | null; logTimes: Date[]; slots: Date[]; moved?: Date[] | null; between?: Date[]; others?: Other[] }, clock: Clock): LateStamps {
  const { sameHour, sameRow, sameDay } = clock;
  const byTime = (a: Date, b: Date) => a.getTime() - b.getTime();
  if (!s.onMoveDay && s.oldTimeThatDay) {
    if (!due) return s;
    const old = s.oldTimeThatDay;
    const dayLogs = logTimes.filter((l) => sameDay(l, old));
    let strays = dayLogs.filter((l) => !slots.some((t) => sameHour(t, l))).sort(byTime);
    let open = slots.filter((t) => !dayLogs.some((l) => sameHour(l, t)));
    if (!strays.length || !open.some((t) => sameRow(t, due))) return s;
    const read = { ...s, oldTimeThatDay: null };
    for (const log of [...strays]) {
      const nearest = nearestTo(open, log);
      if (!nearest || absMs(nearest, log) > 4 * 3600 * 1000) continue;
      if (sameRow(nearest, due)) return read;
      open = open.filter((t) => t.getTime() !== nearest.getTime());
      strays = strays.filter((l) => l.getTime() !== log.getTime());
    }
    if (moved) open = open.filter((t) => moved.some((m) => sameRow(m, t)) || sameRow(t, due));
    for (const log of strays) {
      const nearest = nearestTo(open, log);
      if (!nearest) break;
      if (sameRow(nearest, due)) return read;
      open = open.filter((t) => t.getTime() !== nearest.getTime());
    }
    return s;
  }
  if (!s.onMoveDay || !s.movedFrom) return s;
  const from = s.movedFrom;
  const read = { ...s, movedFrom: null };
  if (hasOwnLog(from, logTimes, slots, clock)) return read;
  if (!due || !between.length) return s;
  const listedHour = (link: Date) => slots.some((t) => sameHour(t, link));
  const links = between.filter((link) => !sameHour(link, from) && !slots.some((t) => sameRow(t, link)) && !others.some((o) => sameHour(o.from, link)));
  const strays = logTimes.filter((log) => links.some((l) => (listedHour(l) ? sameRow(l, log) : sameHour(l, log))) && !slots.some((t) => sameRow(t, log)))
    .sort(byTime);
  if (!strays.length) return s;
  let open = [due, ...others.filter((o) => !sameRow(o.due, due) && !logTimes.some((l) => sameHour(l, o.due))
    && !hasOwnLog(o.from, logTimes, slots, clock)).map((o) => o.due)];
  for (const log of strays) {
    const nearest = nearestTo(open, log);
    if (!nearest) break;
    if (sameRow(nearest, due)) return read;
    open = open.filter((t) => t.getTime() !== nearest.getTime());
  }
  return s;
}

type TimeStamp = { at: Date; from: Date | null; fromKey: string | null };

/** A medication's `timesAdded` / `timesRemoved`, as the app, the server (readTimeStamps)
 *  and doseLinks read them: `at` and `from` only as Timestamps (a Date in tests), so a hand
 *  edit storing an ISO string or a number is no stamp (review fl67 i-4) */
function readTimeStamps(map: unknown): Record<string, TimeStamp> {
  const stampTime = (v: unknown): Date | null => (v instanceof Date ? (isNaN(v.getTime()) ? null : v)
    : v && typeof (v as { toDate?: unknown }).toDate === "function" ? (v as { toDate(): Date }).toDate() : null);
  const out: Record<string, TimeStamp> = {};
  if (!map || typeof map !== "object") return out;
  for (const [key, v] of Object.entries(map as Record<string, unknown>)) {
    const o = v && typeof v === "object" ? v as { at?: unknown; from?: unknown; fromKey?: unknown } : null;
    const at = o ? stampTime(o.at) : null;
    const fromKey = o && typeof o.fromKey === "string" && /^([01]\d|2[0-3])[0-5]\d$/.test(o.fromKey) ? o.fromKey : null;
    if (at && /^([01]\d|2[0-3])[0-5]\d$/.test(key)) out[key] = { at, from: stampTime(o!.from), fromKey };
  }
  return out;
}

/** LateRule.timesBetween */
function timesBetween(s: LateStamps, removed: Record<string, TimeStamp>, clock: Clock): Date[] {
  const { sameDay, sameRow, moment } = clock;
  const from = s.movedFrom, set = s.timeSetAt;
  if (!s.onMoveDay || !from || !set || !lt(from, set)) return [];
  return Object.entries(removed).map(([key, note]) => {
    if (!sameDay(note.at, set) || !(note.at > from) || (note.from && !sameRow(note.from, from))) return null;
    const time = moment(key, set);
    return time && !sameRow(time, from) ? time : null;
  }).filter((t): t is Date => !!t).sort((a, b) => a.getTime() - b.getTime());
}

/** How long after its time a dose turns late (MedicationSchedule.overdueAfter): at its time,
 *  unless its missed-dose window (missedAfterMinutes, 5-720) is longer than the standard 30 minutes */
function doseOverdueAfterMs(med: { missedAfterMinutes?: unknown }): number {
  const m = med.missedAfterMinutes;
  const minutes = typeof m === "number" && Number.isFinite(m) ? Math.min(Math.max(Math.round(m), 5), 720) : 30;
  return minutes > 30 ? minutes * 60000 : 0;
}

export type LateMedication = MedicationSchedule & { createdAt?: Stamp; missedAfterMinutes?: unknown; pauses?: unknown };

/** The past pause a dose due at `due` fell in (list 83 D12; the app's
 *  MedicationSchedule.pause(covering:), the server's pauseCovering): `pauses` holds
 *  `{ from, to }`, paused at `from`, turned back on at `to`. A dose due inside one is
 *  excused (never Overdue or missed); one before the pause keeps its state (review fl59 #6).
 *  An entry that can't be read is no pause. */
export function pauseCovering(med: { pauses?: unknown }, due: Date): { from: Date; to: Date } | null {
  const list = Array.isArray(med.pauses) ? med.pauses : [];
  for (const p of list) {
    if (!p || typeof p !== "object") continue;
    const from = toDate((p as { from?: Stamp }).from as Stamp), to = toDate((p as { to?: Stamp }).to as Stamp);
    if (from && to && from.getTime() < to.getTime() && from.getTime() <= due.getTime() && due.getTime() < to.getTime()) return { from, to };
  }
  return null;
}

/**
 * When the dose listed at `due` (on the pet's clock, as Today lists it) turns late if still not
 * given, and the time "Overdue since" names: the server's doseLate. `lateAt` null: not late that
 * day. `logs`: this medication's logs, their `scheduledTime` on the pet's clock
 * (doseLogsOnPetClock); `slots`: its dose times listed that day; `now`: when the stamps are read.
 */
export function doseLate(med: LateMedication, due: Date, logs: { scheduledTime?: Stamp }[], slots: Date[], now: Date, tz?: string):
  { lateAt: Date | null; since: Date } {
  const clock = lateClock(tz);
  const added = readTimeStamps(med.timesAdded);
  const removed = readTimeStamps(med.timesRemoved);
  const addedAt = toDate(med.createdAt as Stamp);
  // MedicationSchedule.lateStamps(forDue:)
  const stampsFor = (d: Date): LateStamps => {
    // A dose due while it was paused reads as added after its time (list 83 D12)
    const pause = pauseCovering(med, d);
    if (pause) return { ...NO_STAMPS, addedAt: pause.to };
    const stamp = added[clock.timeKey(d)];
    if (!stamp) return { ...NO_STAMPS, addedAt };
    const oldTimeThatDay = stamp.from && lt(d, stamp.at) && !clock.sameDay(d, stamp.at) ? clock.sameClock(stamp.from, d) : null;
    return { addedAt, timeSetAt: stamp.at, movedFrom: stamp.from, onMoveDay: clock.sameDay(d, stamp.at), oldTimeThatDay };
  };
  // MedicationSchedule.handledLateStamps(forDue:logTimes:calendar:)
  let stamps = stampsFor(due);
  if ((stamps.onMoveDay && stamps.movedFrom) || stamps.oldTimeThatDay) {
    const logTimes = logs.map((l) => toDate(l.scheduledTime)).filter((t): t is Date => !!t);
    const moved = stamps.oldTimeThatDay ? slots.filter((t) => stampsFor(t).oldTimeThatDay) : null;
    const own = doseLinks(med, tz)(due);
    const between = timesBetween(stamps, removed, clock).filter((link) => own.some((o) => clock.sameRow(o, link)));
    // LateRule.otherMisses
    const others: Other[] = stamps.onMoveDay ? slots.filter((t) => !clock.sameRow(t, due)).map((t) => {
      const row = stampsFor(t);
      return row.onMoveDay && row.movedFrom && row.timeSetAt && lt(row.movedFrom, row.timeSetAt) ? { due: t, from: row.movedFrom } : null;
    }).filter((o): o is Other => !!o) : [];
    stamps = droppingHandledMove(stamps, { due, logTimes, slots, moved, between, others }, clock);
  }
  const overdueAfter = doseOverdueAfterMs(med);
  const lateAt = lateMoment(due, overdueAfter > 0 ? plusMs(due, overdueAfter) : null, stamps, now, tz);
  return { lateAt, since: countedFrom(due, stamps, now) };
}

export type MealStampSource = {
  mealAdded?: Record<string, unknown>;
  mealMoves?: Record<string, unknown>;
} | null | undefined;

/**
 * A meal's stamps (the app's FeedingScheduleItem.lateStamps): when it was added
 * (`mealAdded.<id>`), and its last move (`mealMoves.<id>` = { at, time, from?, took? }) when
 * that move names its old time and is to the time the meal has now (`mealTime`, "HH:mm" on the
 * pet's clock). A move without its old time, or to another time than the meal's now, excuses
 * nothing: the meal can be late. `due`: the meal's time on the day judged.
 */
export function mealLateStamps(schedule: MealStampSource, itemId: string, mealTime: string, due: Date, tz?: string): LateStamps {
  const stampTime = (v: unknown): Date | null => (v instanceof Date ? (isNaN(v.getTime()) ? null : v)
    : v && typeof (v as { toDate?: unknown }).toDate === "function" ? (v as { toDate(): Date }).toDate() : null);
  const addedAt = stampTime(schedule?.mealAdded?.[itemId]);
  const raw = schedule?.mealMoves?.[itemId];
  const move = raw && typeof raw === "object" ? raw as { at?: unknown; time?: unknown; from?: unknown; took?: unknown } : null;
  const at = move ? stampTime(move.at) : null;
  const from = move ? stampTime(move.from) : null;
  if (!move || !at || typeof move.time !== "string" || !from || move.time !== mealTime) return { ...NO_STAMPS, addedAt };
  // Took over a removed meal's miss (FeedingScheduleItem.tookOverMiss): this one's adding excuses nothing
  const tookOverMiss = lt(from, at) && (move.took === true || (!!addedAt && absMs(addedAt, at) < 1000));
  const clock = lateClock(tz);
  // LateRule.oldTime(onDayOf:stamp:): a row on a day before the move
  const oldTimeThatDay = !tookOverMiss && lt(due, at) && !clock.sameDay(due, at) ? clock.sameClock(from, due) : null;
  return { addedAt: tookOverMiss ? null : addedAt, timeSetAt: at, movedFrom: from, onMoveDay: clock.sameDay(due, at), oldTimeThatDay };
}

/** Whether the owner's "Show overdue" setting flags this pet's rows (the app's Today and pet
 *  page: `showOverdueReminders`, on unless turned off, or the pet in `overdueReminderPetIds`;
 *  always for a pet one doesn't own) */
export function flagsOverdue(profile: { showOverdueReminders?: unknown; overdueReminderPetIds?: unknown } | null | undefined,
  petId: string, isOwner: boolean): boolean {
  if (!isOwner) return true;
  if (profile?.showOverdueReminders !== false) return true;
  return Array.isArray(profile?.overdueReminderPetIds) && profile!.overdueReminderPetIds.includes(petId);
}
