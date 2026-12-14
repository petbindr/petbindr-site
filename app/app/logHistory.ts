// Dose and feeding history on a pet's page (list 75 #8, web review #10): "did anyone
// give it yesterday?", and the record for a vet visit. Read only, a day at a time:
// each meal and dose that was due, who did it and when, late ones, skipped ones and
// missed ones, then anything logged at another time.
//
// The same matching as Today (tasksFor: the app's log-to-dose pairing) and the same
// late rule (today.ts, "The late rule"), read now: a dose or meal whose time had
// passed when it was put on the schedule isn't owed that day, as on Today. Like the
// app's medication log for the vet (DoseLogReport), a dose or meal not logged is
// only called missed from the first one logged here; before that it reads "Nothing
// logged". A missed one is never shown as given: only a log makes a row done.
//
// Types only from today.ts: this file runs in node tests on its own (scripts/log-history-test.mts), so Today's
// functions are passed in (`T`).

import type * as TodayModule from "./today";
import type { FeedingLog, FeedingSchedule, MedicationLog, MedicationSchedule, TodayTask, Stamp } from "./today";

export type TodayFns = Pick<typeof TodayModule,
  "tasksFor" | "partsIn" | "dateIn" | "startOfDay" | "sameDay" | "toDate" | "validZone" | "doseLate" | "doseLogsOnPetClock" |
  "lateMoment" | "mealLateStamps" | "mealMoveOf" | "countedFrom">;

/** How far back the history reads: the app's Medication History and Calendar (LogHistory.full) */
export const HISTORY_DAYS = 90;
/** Days read per page: today and the 7 before it first (the app's recent window), then a week at a time */
export const PAGE_DAYS = 7;
/** Logs per query per page; a full answer may be cut short (see `coveredFrom`) */
export const PAGE_LIMIT = 400;
/** Given this long after the time it counted from reads "late" (the app's isOnTime, DoseLogReport.lateCount) */
export const LATE_AFTER_MS = 30 * 60 * 1000;
/** A dose isn't called missed until this long after its late moment (DoseLogReport.missedAfter) */
export const MISSED_AFTER_MS = 60 * 60 * 1000;

export type HistoryStatus =
  | { kind: "done"; at: Date; by: string; lateMinutes: number | null; amount?: "all" | "some" | "none" }
  | { kind: "skipped"; at: Date; by: string }
  | { kind: "missed" }        // owed, past its time, nothing logged
  | { kind: "notLogged" }     // nothing logged, from before logging of this one started
  | { kind: "overdue" }       // late, under an hour past it, nothing logged yet (Today's "Overdue")
  | { kind: "notYet" };       // today, not late yet

export type HistoryRow = {
  key: string;
  kind: "feeding" | "medication";
  /** The time it was due (on the pet's clock); for a log at no listed time, the time it was logged for */
  time: Date;
  title: string;
  detail: string;
  status: HistoryStatus;
  /** Logged at no time on the schedule that day (an extra dose, a moved or removed time, a stopped medication) */
  unscheduled?: boolean;
  /** mg/dL */
  glucose?: number;
  note?: string;
  logId?: string;
  /** Who logged it (user ID), for who may change the note */
  byUserId?: string;
  /** The note as saved (with a sitter link's credit), for editing */
  rawNote?: string;
};

export type HistoryDay = { day: Date; rows: HistoryRow[] };

export type HistoryInput = {
  petId: string; petName: string; timeZone?: string | null;
  feeding: FeedingSchedule; medications: (MedicationSchedule & { createdAt?: Stamp; missedAfterMinutes?: unknown })[];
  feedingLogs: FeedingLog[]; medicationLogs: MedicationLog[];
  names: Record<string, string>;
  /** The first day whose logs are all loaded (start of a day on the pet's clock) */
  loadedFrom: Date;
  now: Date;
};

/** "Given by Sam (sitter link). Vomited after" → ("Sam", "Vomited after"): DoseLogReport.splitLinkNote */
export function splitLinkNote(note: string): { name: string; rest: string } | null {
  const prefix = "Given by ", marker = " (sitter link)";
  if (!note.startsWith(prefix)) return null;
  const i = note.indexOf(marker);
  if (i < 0) return null;
  const name = note.slice(prefix.length, i);
  if (!name) return null;
  let rest = note.slice(i + marker.length).trim();
  if (rest.startsWith(".")) rest = rest.slice(1).trim();
  return { name, rest };
}

/** A new note that keeps a link sitter's credit: DoseLogReport.noteKeepingLinkCredit */
export function noteKeepingLinkCredit(original: string, newNote: string): string {
  const note = newNote.trim();
  const link = splitLinkNote(original);
  if (!link) return note;
  const credit = `Given by ${link.name} (sitter link)`;
  return note ? `${credit}. ${note}` : credit;
}

/** The days to show, newest first: today back to `loadedFrom`, on the pet's clock */
export function historyDays(T: TodayFns, now: Date, loadedFrom: Date, tz?: string): Date[] {
  const days: Date[] = [];
  const p = T.partsIn(now, tz);
  for (let i = 0; i <= HISTORY_DAYS; i++) {
    const day = T.startOfDay(T.dateIn(p.y, p.m, p.d - i, 12, 0, tz), tz);
    if (day.getTime() < loadedFrom.getTime()) break;
    days.push(day);
  }
  return days;
}

/** Where a page of logs ends (start of a day): `from`, unless the answer was full, then the
 *  day after its oldest log's (that day may be cut short): LogHistory.loadedSince */
export function coveredFrom(T: TodayFns, from: Date, count: number, oldest: Date | null, tz?: string): Date {
  if (count < PAGE_LIMIT || !oldest) return from;
  const p = T.partsIn(oldest, tz);
  const next = T.startOfDay(T.dateIn(p.y, p.m, p.d + 1, 12, 0, tz), tz);
  return next.getTime() > from.getTime() ? next : from;
}

/** The first page's start, and each next page's: a week further back, not past 90 days */
export function pageStart(T: TodayFns, now: Date, before: Date | null, tz?: string): Date {
  const p = T.partsIn(before || now, tz);
  const start = T.startOfDay(T.dateIn(p.y, p.m, p.d - PAGE_DAYS, 12, 0, tz), tz);
  const oldest = oldestDay(T, now, tz);
  return start.getTime() < oldest.getTime() ? oldest : start;
}

/** The oldest day the history reads (90 days before today) */
export function oldestDay(T: TodayFns, now: Date, tz?: string): Date {
  const p = T.partsIn(now, tz);
  return T.startOfDay(T.dateIn(p.y, p.m, p.d - HISTORY_DAYS, 12, 0, tz), tz);
}

const minutesBetween = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / 60000);

export function buildHistory(T: TodayFns, input: HistoryInput): HistoryDay[] {
  const tz = T.validZone(input.timeZone);
  const { now, names } = input;
  const medById = new Map(input.medications.map((m) => [m.id, m]));
  // Missed counts from the first one logged here (DoseLogReport.countsFrom), an hour before it
  const firstDose = new Map<string, number>();
  for (const l of input.medicationLogs) {
    const at = T.toDate(l.scheduledTime)?.getTime();
    if (at !== undefined && l.scheduleId && !(firstDose.get(l.scheduleId)! <= at)) firstDose.set(l.scheduleId, at);
  }
  const firstMeal = input.feedingLogs.reduce<number | null>((min, l) => {
    const at = (T.toDate(l.completedAt) || T.toDate(l.date))?.getTime();
    return at === undefined || (min !== null && min <= at) ? min : at;
  }, null);
  const mealCountsFrom = firstMeal === null ? null : firstMeal - 3600 * 1000;

  const days = historyDays(T, now, input.loadedFrom, tz);
  const usedMeal = new Set<string>();
  const usedDose = new Set<string>();
  const out: HistoryDay[] = [];

  for (const day of days) {
    // Today's own rows: as Today shows them; earlier days: that day's (noon on the pet's clock)
    const isToday = T.sameDay(day, now, tz);
    const p = T.partsIn(day, tz);
    const at = isToday ? now : T.dateIn(p.y, p.m, p.d, 12, 0, tz);
    const tasks = T.tasksFor({
      petId: input.petId, petName: input.petName, timeZone: tz, feeding: input.feeding, feedingLogs: input.feedingLogs,
      medications: input.medications, medicationLogs: input.medicationLogs,
    }, at, names);
    const rows: HistoryRow[] = [];
    const medSlots = new Map<string, Date[]>();
    for (const t of tasks) if (t.kind === "medication") medSlots.set(t.itemId, [...(medSlots.get(t.itemId) || []), t.time]);

    for (const t of tasks) {
      const row = rowFor(T, t, input, tz, medSlots, firstDose, mealCountsFrom, medById);
      if (!row) continue;
      if (t.done) (t.kind === "feeding" ? usedMeal : usedDose).add(t.done.logId);
      rows.push(row);
    }

    // Logged at no listed time that day: shown at its own time, never dropped
    for (const l of input.medicationLogs) {
      if (usedDose.has(l.id) || !l.scheduleId) continue;
      const med = medById.get(l.scheduleId);
      const onClock = med ? T.doseLogsOnPetClock([l], med, now, tz)[0] || l : l;
      const due = T.toDate(onClock.scheduledTime);
      if (!due || !T.sameDay(due, day, tz)) continue;
      usedDose.add(l.id);
      rows.push(doseLogRow(T, l, due, med?.medicationName || l.medicationName || "Medication", (med?.dosage || l.dosage || "").trim(), names, true));
    }
    for (const l of input.feedingLogs) {
      if (usedMeal.has(l.id)) continue;
      const when = T.toDate(l.date) || T.toDate(l.completedAt);
      if (!when || !T.sameDay(when, day, tz)) continue;
      // A log of a meal still on the schedule, made at another time (a moved meal):
      // only when Today didn't take it for that meal
      usedMeal.add(l.id);
      const doneAt = T.toDate(l.completedAt) || when;
      rows.push({
        key: `meal-log-${l.id}`, kind: "feeding", time: doneAt, title: mealTitle(l.mealTime), detail: "", unscheduled: true,
        status: { kind: "done", at: doneAt, by: l.completedByName || "Someone", lateMinutes: null, amount: amountOf(l.amount) },
        logId: l.id, byUserId: l.completedBy || "",
      });
    }
    rows.sort((a, b) => a.time.getTime() - b.time.getTime() || a.title.localeCompare(b.title));
    out.push({ day, rows });
  }
  return out;
}

function amountOf(a: unknown): "all" | "some" | "none" {
  return a === "some" || a === "none" ? a : "all";
}

/** "Breakfast" etc. from a log's "HH:mm", like mealName; "Meal" if unknown */
function mealTitle(mealTime?: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(mealTime || "");
  if (!m) return "Meal";
  const h = Number(m[1]);
  return h < 11 ? "Breakfast" : h < 16 ? "Lunch" : "Dinner"; // today.ts mealName
}

function rowFor(T: TodayFns, t: TodayTask, input: HistoryInput, tz: string | undefined, medSlots: Map<string, Date[]>,
  firstDose: Map<string, number>, mealCountsFrom: number | null, medById: Map<string, HistoryInput["medications"][number]>): HistoryRow | null {
  const { now } = input;
  // The late rule read now (Today reads it at the day it shows)
  let lateAt: Date | null;
  let since: Date;
  if (t.kind === "medication") {
    const med = medById.get(t.itemId)!;
    const lateLogs = T.doseLogsOnPetClock(input.medicationLogs, med, now, tz).filter((l) => l.scheduleId === med.id);
    const late = T.doseLate(med, t.time, lateLogs, medSlots.get(t.itemId) || [t.time], now, tz);
    lateAt = late.lateAt;
    since = late.since;
  } else {
    const stamps = T.mealLateStamps(input.feeding, t.itemId, t.mealTime || "", t.time, tz);
    lateAt = T.lateMoment(t.time, null, stamps, now, tz, !!t.fedBeforeMove);
    since = T.countedFrom(t.time, stamps, now);
  }
  const base = { key: t.key + "-" + t.time.getTime(), kind: t.kind, time: t.time, title: t.title, detail: t.detail };
  if (t.done) {
    if (t.kind === "medication") {
      const log = input.medicationLogs.find((l) => l.id === t.done!.logId);
      return { ...doseLogRow(T, log!, t.time, t.title, t.detail, input.names, false, since, lateAt), key: base.key };
    }
    const late = lateAt ? minutesBetween(t.done.at, since) : null;
    return {
      ...base,
      status: { kind: "done", at: t.done.at, by: t.done.by, amount: t.done.amount, lateMinutes: late !== null && late * 60000 > LATE_AFTER_MS ? late : null },
      logId: t.done.logId, byUserId: t.done.byUserId,
    };
  }
  // Not owed that day (its time had passed when it was put on, or fed before it was moved): not listed
  if (!lateAt) return null;
  if (lateAt.getTime() > now.getTime()) return { ...base, status: { kind: "notYet" } };
  const countsFrom = t.kind === "medication"
    ? (firstDose.has(t.itemId) ? firstDose.get(t.itemId)! - 3600 * 1000 : null)
    : mealCountsFrom;
  // Late, but not an hour past it yet: "Overdue", not missed yet
  if (lateAt.getTime() + MISSED_AFTER_MS > now.getTime()) return { ...base, status: { kind: "overdue" } };
  return { ...base, status: countsFrom !== null && t.time.getTime() >= countsFrom ? { kind: "missed" } : { kind: "notLogged" } };
}

function doseLogRow(T: TodayFns, log: MedicationLog, due: Date, title: string, detail: string, names: Record<string, string>,
  unscheduled: boolean, since: Date = due, lateAt: Date | null = due): HistoryRow {
  const raw = (log.notes || "").trim();
  const link = String(log.ownerId || "").startsWith("link:") ? splitLinkNote(raw) : null;
  const uid = log.givenBy || log.ownerId || "";
  const by = link?.name || (log.changedBy && names[log.changedBy]) || names[uid] || "Someone";
  const given = T.toDate(log.actualTime) || due;
  const late = !unscheduled && lateAt ? minutesBetween(given, since) : null;
  const status: HistoryStatus = log.wasGiven === false
    ? { kind: "skipped", at: T.toDate(log.changedAt) || given, by }
    : { kind: "done", at: given, by, lateMinutes: late !== null && late * 60000 > LATE_AFTER_MS ? late : null };
  return {
    key: `dose-${log.id}`, kind: "medication", time: due, title, detail, status, unscheduled,
    ...(typeof log.glucose === "number" ? { glucose: log.glucose } : {}),
    ...((link ? link.rest : raw) ? { note: link ? link.rest : raw } : {}),
    logId: log.id, byUserId: uid, rawNote: raw,
  };
}
