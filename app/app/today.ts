// Today's feedings and doses for the web app (petbindr.com/app), worked out
// the same way as the iPhone app (PetBindr/TodayTasks.swift) and the server
// (functions/index.js shouldGiveOn / doseTimesToday). Times are the browser's
// own time zone, which is the co-owner's.

export type FeedingAmount = "all" | "some" | "none";

// pending: saved on this device, not sent yet (no signal). skipped: a dose marked "Not given"
export type Done = { by: string; at: Date; amount: FeedingAmount; logId: string; byUserId: string; pending?: boolean; skipped?: boolean };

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
};

// Firestore values arrive as Timestamps; tests pass Dates
export type Stamp = { toDate(): Date } | Date | null | undefined;
export function toDate(v: Stamp): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  return typeof v.toDate === "function" ? v.toDate() : null;
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** The app's feeding log ID: one per meal per day ("<item>_2026-11-12") */
/** Local noon of that calendar day (see feedingLogDoc) */
export function feedingDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0, 0);
}

export function feedingLogId(itemId: string, day: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${itemId}_${day.getFullYear()}-${p(day.getMonth() + 1)}-${p(day.getDate())}`;
}

/** "Breakfast" / "Lunch" / "Dinner", from the time of day */
export function mealName(time: Date): string {
  const h = time.getHours();
  if (h < 11) return "Breakfast";
  if (h < 16) return "Lunch";
  return "Dinner";
}

/** A schedule's time of day, on today's date */
export function todayAt(time: Date, now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), time.getHours(), time.getMinutes());
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86400000);
}

export type MedicationSchedule = {
  id: string; medicationName?: string; dosage?: string; frequency?: string;
  scheduledTimes?: Stamp[]; startDate?: Stamp; endDate?: Stamp; isActive?: boolean;
};

/** Whether a medication is due on `now`'s day (same rules as the app and server) */
export function shouldGiveOn(s: MedicationSchedule, now: Date): boolean {
  if (s.isActive === false) return false;
  const start = toDate(s.startDate);
  const end = toDate(s.endDate);
  if (start && daysBetween(start, now) < 0) return false;
  if (end && daysBetween(end, now) > 0) return false;
  const days = start ? daysBetween(start, now) : 0;
  switch (s.frequency) {
    case "Every Other Day": return days % 2 === 0;
    case "Every 3 Days": return days % 3 === 0;
    case "Weekly": return days % 7 === 0;
    case "Every 2 Weeks": return days % 14 === 0;
    case "Monthly": {
      if (!start) return true;
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      return now.getDate() === Math.min(start.getDate(), daysInMonth);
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

/** Is a meal served on that day (the browser's calendar day)? */
export function mealServedOn(r: MealRepeat, date: Date): boolean {
  const days = repeatWeekdays(r);
  if (days) return days.has(date.getDay());
  const iv = repeatInterval(r);
  if (iv) {
    const diff = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - iv.start) / 86400000);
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

export type FeedingSchedule = { scheduleItems?: { id: string; time?: Stamp; portion?: string }[]; mealDays?: Record<string, MealRepeat> } | null;
export type FeedingLog = { id: string; scheduleItemId?: string; date?: Stamp; completedAt?: Stamp; completedBy?: string; completedByName?: string; amount?: string; pending?: boolean };
export type MedicationLog = { id: string; scheduleId?: string; scheduledTime?: Stamp; actualTime?: Stamp; ownerId?: string; givenBy?: string; notes?: string; wasGiven?: boolean; changedBy?: string; changedAt?: Stamp; pending?: boolean };

export type PetDay = {
  petId: string; petName: string;
  feeding: FeedingSchedule; feedingLogs: FeedingLog[];
  medications: MedicationSchedule[]; medicationLogs: MedicationLog[];
};

/** Who logged a dose: the app keeps the user in ownerId; link check-offs say "Given by Name (sitter link)" */
function doseBy(log: MedicationLog, names: Record<string, string>): string {
  const m = /^Given by (.+?) \(sitter link\)$/.exec(log.notes || "");
  if (m) return m[1];
  const uid = log.givenBy || log.ownerId || "";
  return names[uid] || "Someone";
}

/** Who the row names: whoever last changed the dose ("Didn't Give It" / "Given
 *  After All", which keep the log its giver's), else who logged it. An owner
 *  marking a sitter's dose not given read "Skipped by" the sitter (hand-check 17). */
function doseShownBy(log: MedicationLog, names: Record<string, string>): string {
  return (log.changedBy && names[log.changedBy]) || doseBy(log, names);
}

/** The logs that count for one dose time, the same as the app's MedicationLog.forSlot
 *  (and the server's logsForDoses): logs scheduled in that hour; otherwise a log
 *  whose time is no longer on the schedule (the time was moved after it was given)
 *  goes to the nearest open time within 4 hours, on the same day. */
export function logsForSlot(slot: Date, slots: Date[], logs: MedicationLog[]): MedicationLog[] {
  const at = (l: MedicationLog) => toDate(l.scheduledTime)!;
  const sameHour = (a: Date, b: Date) => sameDay(a, b) && a.getHours() === b.getHours();
  const matched = logs.filter((l) => sameHour(at(l), slot));
  if (matched.length) return matched;
  const open = slots.filter((s) => !logs.some((l) => sameHour(at(l), s)));
  const orphans = logs.filter((l) => sameDay(at(l), slot) && !slots.some((s) => sameHour(at(l), s)))
    .sort((a, b) => at(a).getTime() - at(b).getTime());
  const mine: MedicationLog[] = [];
  for (const l of orphans) {
    const distance = (s: Date) => Math.abs(s.getTime() - at(l).getTime());
    let nearest: Date | null = null;
    for (const s of open) if (!nearest || distance(s) < distance(nearest)) nearest = s;
    if (!nearest || distance(nearest) > 4 * 3600 * 1000) continue;
    open.splice(open.indexOf(nearest), 1);
    if (nearest.getTime() === slot.getTime()) mine.push(l);
  }
  return mine;
}

export function tasksFor(day: PetDay, now: Date, names: Record<string, string>): TodayTask[] {
  const tasks: TodayTask[] = [];
  for (const item of day.feeding?.scheduleItems || []) {
    const t = toDate(item.time);
    if (!t || !mealServedOn(day.feeding?.mealDays?.[item.id], now)) continue; // a meal's day off
    const time = todayAt(t, now);
    const log = day.feedingLogs.find((l) => l.scheduleItemId === item.id && toDate(l.date) && sameDay(toDate(l.date)!, now));
    tasks.push({
      key: `${day.petId}-feed-${item.id}`, kind: "feeding", petId: day.petId, petName: day.petName,
      itemId: item.id, title: mealName(time), detail: (item.portion || "").trim(), time,
      done: log ? {
        by: log.completedByName || "Someone", at: toDate(log.completedAt) || time,
        amount: log.amount === "some" || log.amount === "none" ? log.amount : "all",
        logId: log.id, byUserId: log.completedBy || "", pending: log.pending === true,
      } : null,
    });
  }
  for (const med of day.medications) {
    if (!shouldGiveOn(med, now)) continue;
    const slots = (med.scheduledTimes || []).map(toDate).filter((t): t is Date => !!t).map((t) => todayAt(t, now));
    // Today's doses' logs for this medication: by the dose's own day, like the
    // app's todaysLogs and the server (Fresh list 15 O5: by when it was given,
    // today's 12 AM dose given at 11:55 PM read "not given" here)
    const medLogs = day.medicationLogs.filter((l) => {
      const due = toDate(l.scheduledTime);
      return l.scheduleId === med.id && due && sameDay(due, now);
    });
    for (const time of slots) {
      // Like the app (MedicationLog.forSlot) and the server (logsForDoses): a log
      // for this time, or one made before the time was moved (2026-11-29 review #2:
      // the 8 AM dose moved to 10 AM after it was given read "not given" here)
      const mine = logsForSlot(time, slots, medLogs);
      const log = mine.find((l) => l.wasGiven !== false) || mine[0];
      tasks.push({
        key: `${day.petId}-med-${med.id}-${time.getTime()}`, kind: "medication", petId: day.petId, petName: day.petName,
        itemId: med.id, title: med.medicationName || "Medication", detail: (med.dosage || "").trim(), time,
        done: log ? {
          by: doseShownBy(log, names),
          // A skipped dose: when it was marked not given, if known
          at: (log.wasGiven === false && toDate(log.changedAt)) || toDate(log.actualTime) || time, amount: "all", logId: log.id,
          byUserId: log.givenBy || log.ownerId || "", pending: log.pending === true, skipped: log.wasGiven === false,
        } : null,
      });
    }
  }
  return tasks;
}

// MARK: - What a check-off saves (the same fields as the app; see firestore.rules)

/** pets/{petId}/feedingLogs/{id}: one per meal per day */
export function feedingLogDoc(petId: string, itemId: string, uid: string, name: string, now: Date, amount: FeedingAmount, rowTime: Date = now) {
  // The day of the row tapped, not of the tap (a page left open past midnight).
  // Stored at local noon, like the app (FeedingStore.feedingDay): at midnight, a
  // co-owner in another time zone read it as the day before.
  const day = feedingDay(rowTime);
  const id = feedingLogId(itemId, day);
  return {
    id,
    data: {
      id, petId, scheduleItemId: itemId, completedAt: now, completedBy: uid, completedByName: name, date: day,
      ...(amount !== "all" ? { amount } : {}),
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

/** pets/{petId}/medicationLogs/{id}: the app keeps who gave it in "ownerId" */
export function medicationLogDoc(petId: string, scheduleId: string, name: string, dosage: string, due: Date, uid: string, now: Date, id: string) {
  return {
    id,
    data: {
      id, ownerId: uid, petId, scheduleId, medicationName: name, dosage,
      scheduledTime: due, actualTime: now, wasGiven: true, notes: "", via: "web",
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
