// Changing feeding times and medications from petbindr.com/app (owners and
// co-owners, e.g. on Android). Written the way the iPhone app writes them, so
// the app reads them unchanged:
//  - the feeding schedule (pets/{id}/feedingSchedule/schedule): scheduleItems
//    [{ id, time, portion, notes? }], feedingInfo.*, and mealDays.<mealId>
//    for meals that aren't every day (see MealRepeat in today.ts);
//  - medications (pets/{id}/medicationSchedules/{id}): the app's
//    MedicationSchedule fields (Models/MedicationSchedule.swift).
// Only what was changed here is written (field by field, meal by meal), and
// something changed both here and elsewhere since the editor opened stops the
// save with a message, like the app (FeedingStore.mergedChanges, FieldMerge).
import type { MealRepeat, Stamp } from "./today"; // types only: this file runs in node tests on its own

function toDate(v: Stamp): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  return typeof v.toDate === "function" ? v.toDate() : null;
}

export type Meal = { id: string; time?: Stamp | Date; portion?: string; notes?: string; timesZoneRead?: string };
export type FeedingInfo = { foodName?: string; defaultPortion?: string; specialBowl?: string; feedingLocation?: string; specialInstructions?: string };
/** When a time was put where it is (`at`) and, for a move, the time it had before as a
 *  moment on the day of the move (`from`; the app's LateRule.TimeStamp) */
export type TimeStamp = { at?: Stamp | Date; from?: Stamp | Date;
  /** A medication's move: the key of the time it was moved from; on a removal note, the key
   *  the removed time had been moved from that day (list 63 O1, the app's TimeStamp.fromKey) */
  fromKey?: string };
export type Schedule = { feedingInfo?: FeedingInfo; scheduleItems?: Meal[]; mealDays?: Record<string, MealRepeat>;
  mealMoves?: Record<string, TimeStamp & { time?: string; took?: boolean }>; mealAdded?: Record<string, Stamp | Date>;
  /** The meals taken off the list in the last two days (the app's MealRemoval): when, the
   *  time it had and, if it was owed and that had passed, that moment until a meal added
   *  the same day takes the miss over (review fl60 #11) */
  mealRemoved?: Record<string, TimeStamp & { time?: string }>;
  timesZone?: string; timesZoneRead?: string } | null;

/** How long a removed meal's stamps are kept before a save of the list prunes them
 *  (the app's MealLogReport.stampKeep) */
export const STAMP_KEEP_MS = 2 * 86400_000;
const PLAIN_ID = /^[A-Za-z0-9_-]+$/;
const SLACK_MS = 120_000;
const when = (v: unknown): Date | null => { try { return v instanceof Date ? v : toDate(v as Stamp) ?? null; } catch { return null; } };
/** A stored `{ at, from? }` read: null when `at` can't be */
function readStamp(v: unknown): { at: Date; from?: Date; time?: string; took?: true; fromKey?: string } | null {
  if (!v || typeof v !== "object" || v instanceof Date) return null;
  const at = when((v as TimeStamp).at);
  if (!at) return null;
  const from = when((v as TimeStamp).from) || undefined, time = (v as { time?: unknown }).time;
  const fromKey = (v as TimeStamp).fromKey;
  return { at, ...(from ? { from } : {}), ...(typeof time === "string" ? { time } : {}), ...((v as { took?: unknown }).took === true ? { took: true as const } : {}),
    ...(typeof fromKey === "string" && /^([01]\d|2[0-3])[0-5]\d$/.test(fromKey) ? { fromKey } : {}) };
}

/** The stored stamps (`mealMoves.<id>`, `mealAdded.<id>`) a save of the meal list
 *  removes (review fl59 #18; the app's MealLogReport.staleStamps): those of a meal
 *  on none of the lists (`keep`: stored, edited here, as opened) removed more than two
 *  days ago (`removedAt`: from `mealRemoved`, review fl60 #17a; a meal with no removal
 *  noted counts from the stamp's own date, as before). Nothing reads a stamp of a meal
 *  that isn't on the list. One that can't be read, is dated ahead, or whose id isn't a
 *  plain field name stays. */
export function staleStamps(stamps: Record<string, unknown> | undefined, at: (v: unknown) => Date | null, keep: Set<string>, now: Date,
  removedAt: (id: string) => Date | null = () => null): string[] {
  if (!stamps || typeof stamps !== "object" || Array.isArray(stamps)) return [];
  return Object.keys(stamps).filter((id) => {
    if (keep.has(id) || !PLAIN_ID.test(id)) return false;
    const made = removedAt(id) || at((stamps as Record<string, unknown>)[id]);
    return !!made && now.getTime() - made.getTime() > STAMP_KEEP_MS;
  }).sort();
}

/** Something changed here and elsewhere since the editor opened */
export class ChangedElsewhere extends Error {
  what: string;
  constructor(what: string) { super(`Someone else changed ${what} while you were editing.`); this.what = what; }
}

/** The app's frequency names (MedicationFrequency raw values); anything else won't load in the app */
export const FREQUENCIES = ["Daily", "Twice Daily", "Three Times Daily", "Every Other Day", "Every 3 Days", "Weekly", "Every 2 Weeks", "Monthly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
/** The frequency stored text names, ignoring case and spaces around it (" weekly " is
 *  "Weekly"; list 63, review fl62 #i-6), as the app (MedicationFrequency.reading) and the
 *  server (frequencyOf) read it. Null for text no app writes. */
export function pickableFrequency(text: unknown): Frequency | null {
  if (typeof text !== "string") return null;
  const key = text.trim().toLowerCase();
  return FREQUENCIES.find((f) => f.toLowerCase() === key) || null;
}
/** As `pickableFrequency`, and a stored "Custom" reads as "Custom", as the app's `.custom`
 *  (D25, 2026-12-17); "Custom" can't be picked, so the editor and the saves use `pickableFrequency`. */
export function frequencyOf(text: unknown): Frequency | "Custom" | null {
  const pick = pickableFrequency(text);
  if (pick) return pick;
  return typeof text === "string" && text.trim().toLowerCase() === "custom" ? "Custom" : null;
}
/** The frequency as it reads on a page: its label for stored text that names one
 *  (" weekly" is "Weekly", as the app and the editor show it; list 63 O5, O4 finding 2),
 *  else the stored text trimmed; "Custom" for none, as the app's frequencyLabel (D25). */
export function frequencyLabel(text: unknown): string {
  return frequencyOf(text) || (typeof text === "string" ? text.trim() : "") || "Custom";
}
/** How many times a day each frequency expects (the app's timesPerDay) */
export function timesPerDay(f: string): number { return f === "Twice Daily" ? 2 : f === "Three Times Daily" ? 3 : 1; }
/** The daily frequency that names this many times, when a time is added or removed: the app's
 *  editor keeps Daily / Twice / Three Times Daily at 1 / 2 / 3 times, and the link page reads the
 *  frequency ("Three times daily, 10:00 AM" with one time; list 64 O4 finding 1). A fourth time
 *  stays Three Times Daily (the app numbers it); other frequencies and stored text stay as picked. */
export function frequencyForTimes(f: string, count: number): string {
  if (f !== "Daily" && f !== "Twice Daily" && f !== "Three Times Daily") return f;
  return count <= 1 ? "Daily" : count === 2 ? "Twice Daily" : "Three Times Daily";
}

/** A new id, the app's style (Swift's UUID().uuidString) */
export function newId(): string {
  return (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`).toUpperCase();
}

// --- the pet's home clock ----------------------------------------------------
// Meal and dose times are read on the pet's home clock (pets/{id}.homeTimeZone)
// by the app, the server and Today. The pet page and its editors used the
// browser's (hand-check 19 finding 3: a New York browser showed an LA pet's
// 7 AM breakfast as 10:00 AM and saved what was typed on New York's clock).
// tz undefined: the browser's. (Here rather than imported from today.ts: this
// file runs in node tests on its own.)
type Wall = { y: number; m: number; d: number; h: number; mi: number };
const wallFormats = new Map<string, Intl.DateTimeFormat>();
export function wallIn(date: Date, tz?: string): Wall {
  if (!tz) return { y: date.getFullYear(), m: date.getMonth(), d: date.getDate(), h: date.getHours(), mi: date.getMinutes() };
  let f = wallFormats.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23",
        year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    } catch { return wallIn(date); }
    wallFormats.set(tz, f);
  }
  const parts = f.formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || "0");
  return { y: get("year"), m: get("month") - 1, d: get("day"), h: get("hour") % 24, mi: get("minute") };
}
function validTz(tz: string): boolean {
  if (wallFormats.has(tz)) return true;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}
/** The instant that reads y-m-d h:mi in tz (m 0-based) */
export function instantIn(y: number, m: number, d: number, h: number, mi: number, tz?: string): Date {
  if (!tz || !validTz(tz)) return new Date(y, m, d, h, mi, 0, 0);
  const wanted = Date.UTC(y, m, d, h, mi);
  const offsetAt = (t: number) => {
    const p = wallIn(new Date(t), tz);
    return Date.UTC(p.y, p.m, p.d, p.h, p.mi) - Math.floor(t / 60000) * 60000;
  };
  const first = wanted - offsetAt(wanted);
  return new Date(wanted - offsetAt(first));
}

/** "07:30" for a time input, on the pet's home clock */
/**
 * The moves to save with an edit of the feeding times (`mealMoves.<id>`; review
 * fl34 #2, the app's MealLogReport.moves): each meal whose time on the pet's clock
 * was changed here (from when the editor opened, and from what's stored now),
 * dated `now`. A check-off made after it on a copy that hadn't seen the move still
 * counts (today.ts logIsForMeal). Added and removed meals aren't moves.
 */
export function mealMoves(opened: Schedule, mine: Meal[], current: Schedule, tz?: string, now = new Date()): Record<string, { at: Date; time: string; from?: Date; took?: true }> {
  const out: Record<string, { at: Date; time: string; from?: Date; took?: true }> = {};
  for (const m of mine) {
    const before = opened?.scheduleItems?.find((o) => o.id === m.id);
    const stored = current?.scheduleItems?.find((c) => c.id === m.id);
    if (!before || !stored) continue;
    const time = timeInput(m.time, tz), was = timeInput(stored.time, tz);
    if (!time || time === timeInput(before.time, tz) || time === was) continue;
    // The old time today (`from`): a meal already missed when it is moved stays missed
    // that day in the app (review fl59 #20). A move saved without it reads as from
    // the time the meal had (can't tell, so it can be late).
    // A stored time that can't be read (review fl60 #14; none is written): saved
    // without `from`, which excuses nothing in the app. It was saved as moved from
    // now, which read "moved in advance". (A fed meal goes by its ID: never Overdue.)
    const old = timeAt(was, undefined, now, tz);
    if (!old) { out[`mealMoves.${m.id}`] = { at: now, time }; continue; }
    const last = current?.mealMoves?.[m.id];
    const from = movedFrom(old, last?.time === was ? { at: last.at, from: last.from ?? old } : undefined, now, tz) || old;
    // A meal that took over a removed meal's miss today keeps it through a retime (review
    // fl61 #6; the app's MealMove.took): the move is no longer dated as the meal's adding,
    // so it is marked. The next day it is a plain move. An older app doesn't read the mark.
    const lastRead = last?.time === was ? readStamp(last) : null;
    const took = !!lastRead && tookOver(lastRead, when(current?.mealAdded?.[m.id])) && lastRead.from!.getTime() === from.getTime() && dayKey(lastRead.at, tz) === dayKey(now, tz);
    out[`mealMoves.${m.id}`] = { at: now, time, from, ...(took ? { took: true as const } : {}) };
  }
  return out;
}

/** A meal's move carries the miss of a removed meal (the app's FeedingScheduleItem.tookOverMiss):
 *  dated as the meal's adding and naming a time before that, or marked `took` (retimed since). */
function tookOver(move: { at: Date; from?: Date; took?: true }, added: Date | null): boolean {
  if (!move.from || !(move.from < move.at)) return false;
  return move.took === true || (!!added && Math.abs(added.getTime() - move.at.getTime()) < 1000);
}

/** The `from` of a move made `now` away from a time that was at `old` today (the app's
 *  LateRule.movedFrom). `stored`: the stamp that old time had. Moved again the same day,
 *  the first answer stands: "moved away and back" stays missed, and a time put there
 *  after it had passed (added: no `from`; or moved in advance) stays excused.
 *
 *  `to`: the time it is moved to. A time put on the medication yesterday after its time
 *  (10:00 PM added at 11:00 PM) and nudged today while the old and the new time are both
 *  still ahead keeps no old time (review fl61 #5, as the app): on yesterday's row the old
 *  time read "owed at 10:00 PM", Overdue for a dose that was never owed. */
export function movedFrom(old: Date, stored: TimeStamp | undefined, now: Date, tz?: string, to?: Date | null): Date | undefined {
  const at = toDate(stored?.at as Stamp), first = toDate(stored?.from as Stamp) || undefined;
  if (at && !first && to && old >= now && to >= now && at.getTime() <= now.getTime() + 120_000) {
    const n = wallIn(now, tz), a = wallIn(at, tz), o = wallIn(old, tz);
    if (dayKey(at, tz) === dayKey(instantIn(n.y, n.m, n.d - 1, 12, 0, tz), tz) && instantIn(a.y, a.m, a.d, o.h, o.mi, tz) < at) return undefined;
  }
  if (!at || dayKey(at, tz) !== dayKey(now, tz) || at.getTime() > now.getTime() + 120_000) return old;
  if (first && first < at) return first;
  return old < at ? first : old;
}

export function timeInput(t: Stamp | Date | undefined, tz?: string): string {
  const d = t instanceof Date ? t : toDate(t as Stamp);
  if (!d) return "";
  const w = wallIn(d, tz);
  return `${String(w.h).padStart(2, "0")}:${String(w.mi).padStart(2, "0")}`;
}

/**
 * The zone a schedule's times are written on (review 2026-12-03 #3): the stored
 * list's (`timesZone`, set by the server), else the pet's home zone the page
 * shows, else the browser's. Times typed here are put on this clock and it is
 * sent as `timesZoneRead`, so the server can move them if the pet's home zone
 * changed meanwhile (an offline save sent later, or a move in progress).
 */
export function listZone(current: { timesZone?: string } | null | undefined, tz?: string): string {
  return current?.timesZone || tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Every meal on `zone`'s clock (fl36 follow-up to #7): the clock the save marks
 * the list with (`timesZoneRead`). A meal still carrying its own mark (an offline
 * additions save from the app the server hasn't settled), or a list with an
 * unsettled `timesZoneRead`, is on another clock; the save drops the meal marks
 * (`stored`), so it was read on the list's after it and its time moved. Moved to
 * the same clock time (and date) here first, the app's FeedingSchedule.onClock.
 */
export function mealsOnClock<S extends Schedule>(s: S, zone: string): S {
  if (!s || !validTz(zone)) return s;
  const list = (validTz(s.timesZoneRead || "") && s.timesZoneRead) || (validTz(s.timesZone || "") && s.timesZone) || undefined;
  return { ...s, scheduleItems: (s.scheduleItems || []).map((m) => {
    const from = (m.timesZoneRead && validTz(m.timesZoneRead) ? m.timesZoneRead : undefined) || list;
    const t = m.time instanceof Date ? m.time : toDate(m.time as Stamp);
    if (!from || from === zone || !t) return m;
    const w = wallIn(t, from);
    const { timesZoneRead: _mark, ...meal } = m;
    return { ...meal, time: instantIn(w.y, w.m, w.d, w.h, w.mi, zone) };
  }) };
}

/** A meal or dose time: the time of day on the pet's home clock. An existing
 *  one keeps its date (the app counts a meal from the day it was set); a new one is today. */
export function timeAt(hhmm: string, keepDateOf?: Stamp | Date, now = new Date(), tz?: string): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const base = (keepDateOf instanceof Date ? keepDateOf : toDate(keepDateOf as Stamp)) || now;
  const w = wallIn(base, tz);
  return instantIn(w.y, w.m, w.d, Number(m[1]), Number(m[2]), tz);
}

/** A calendar day as the app's "every N days" counts it (the pet's home day) */
export function dayKey(d: Date, tz?: string): string {
  const w = wallIn(d, tz);
  return `${w.y}-${String(w.m + 1).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
}

// --- comparing saved values -------------------------------------------------

function norm(v: unknown): unknown {
  if (v === undefined || v === null || v === "") return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "object" && typeof (v as { toDate?: unknown }).toDate === "function") return (v as { toDate: () => Date }).toDate().getTime();
  if (Array.isArray(v)) return v.map(norm);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, norm(o[k])]).filter(([, x]) => x !== null));
  }
  return v;
}
export function same(a: unknown, b: unknown): boolean { return JSON.stringify(norm(a)) === JSON.stringify(norm(b)); }

/** A meal as stored: no empty notes (the app leaves notes out when there are none) */
function stored(m: Meal): Meal {
  const out: Meal = { id: m.id, time: m.time, portion: m.portion ?? "" };
  if (m.notes && m.notes.trim()) out.notes = m.notes;
  return out;
}

function mealLabel(m: Meal | undefined): string {
  const d = m && (m.time instanceof Date ? m.time : toDate(m.time as Stamp));
  return d ? `the ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} meal` : "a meal";
}

type Note = { at: Date; time: string; from?: Date };
/**
 * What a save of the meal list writes about the meals it removes (review fl60 #11; the
 * app's MealLogReport.removals). A removed meal kept no memory, so "remove breakfast
 * (8:00, not fed), add an 8:00 meal" and "add a 9:00 meal, then remove breakfast"
 * excused the missed meal in the app: the new one read as added after its time. Each
 * meal removed here is noted (`removed`, for `mealRemoved.<id>`), with the moment it
 * was owed if that has passed today (served today, there at its time; a meal moved
 * after it was missed is owed from its old time). That miss is handed on, as a move's
 * `from` (`inherited`, for `mealMoves.<id>`), to a meal added by this save or a later
 * one that day (the same clock time first, else in clock order), dated as its adding;
 * else to a meal added earlier that day, after the miss, never moved and not retimed
 * here. Handed on, the note has no `from`: one miss is carried once. Only a meal served
 * today takes a miss (review fl61 #10: a weekly meal not served today has no row today,
 * so the miss was gone); with none, the note keeps its `from` for a meal added later.
 */
export function mealRemovals(opened: NonNullable<Schedule>, mine: NonNullable<Schedule>, current: NonNullable<Schedule>, now: Date, tz?: string,
  servedToday: (r: MealRepeat) => boolean = () => true, fed: ReadonlySet<string> = new Set()): { removed: Record<string, Note>; inherited: Record<string, Note> } {
  const today = (d: Date) => d.getTime() <= now.getTime() + SLACK_MS && dayKey(d, tz) === dayKey(now, tz);
  const text = (m: Meal) => timeInput(m.time, tz);
  const mineItems = mine.scheduleItems || [], stored = current.scheduleItems || [];
  const mineIds = new Set(mineItems.map((m) => m.id)), listed = new Set(stored.map((m) => m.id));
  const openedIds = new Set((opened.scheduleItems || []).map((m) => m.id));
  const notes = current.mealRemoved && typeof current.mealRemoved === "object" && !Array.isArray(current.mealRemoved) ? current.mealRemoved : {};
  const addedAt = (id: string) => when(current.mealAdded?.[id]);
  const moveOf = (id: string) => readStamp(current.mealMoves?.[id]);
  const removed: Record<string, Note> = {}, inherited: Record<string, Note> = {};
  let owed: { id: string; time: string; from: Date; here: boolean }[] = [];
  for (const [id, v] of Object.entries(notes)) {
    const note = readStamp(v);
    if (note?.from && today(note.at) && note.from < note.at && !mineIds.has(id) && !listed.has(id)) owed.push({ id, time: note.time || "", from: note.from, here: false });
  }
  for (const was of opened.scheduleItems || []) {
    if (mineIds.has(was.id) || !(listed.has(was.id) || !readStamp(notes[was.id]))) continue;
    const meal = stored.find((m) => m.id === was.id) || was;
    const time = text(meal);
    const note: Note = { at: now, time };
    const old = time ? timeAt(time, undefined, now, tz) : null;
    // A meal fed today owes nothing (review fl61 #1; the app's MealLogReport.removals `fed`)
    if (old && !fed.has(was.id) && servedToday(current.mealDays?.[meal.id])) {
      const last = moveOf(meal.id), added = addedAt(meal.id);
      const from = movedFrom(old, last && last.time === time ? { at: last.at, from: last.from ?? old } : undefined, now, tz) || old;
      // A meal that itself took a miss over (its move dated as its adding) was owed from then
      const heir = !!last && tookOver(last, added);
      const addedLate = !heir && !!added && added.getTime() <= now.getTime() + SLACK_MS && from < added;
      if (from < now && !addedLate) note.from = from;
    }
    removed[was.id] = note;
    if (note.from) owed.push({ id: was.id, time, from: note.from, here: true });
  }
  const order = <T extends { id: string }>(list: T[], key: (x: T) => string) => [...list].sort((a, b) => (key(a) + " " + a.id < key(b) + " " + b.id ? -1 : 1));
  owed = order(owed, (m) => m.time);
  const hand = (miss: (typeof owed)[number], meal: Meal, at: Date) => {
    inherited[meal.id] = { at, time: text(meal), from: miss.from };
    const note = removed[miss.id] || readStamp(notes[miss.id]);
    if (note) removed[miss.id] = { at: note.at, time: note.time || "" };
    owed = owed.filter((m) => m.id !== miss.id);
  };
  // Added by this save
  const serves = (m: Meal) => servedToday(mine.mealDays?.[m.id]);
  let fresh = order(mineItems.filter((m) => !openedIds.has(m.id) && !listed.has(m.id) && serves(m)), text);
  for (const meal of fresh) {
    const miss = owed.find((m) => m.time === text(meal));
    if (!miss) continue;
    hand(miss, meal, now);
    fresh = fresh.filter((m) => m.id !== meal.id);
  }
  for (const meal of fresh) {
    if (!owed.length) break;
    hand(owed[0], meal, now);
  }
  // Added earlier today, after the miss
  for (const miss of owed.filter((m) => m.here)) {
    const heir = order(mineItems, text).find((m) => {
      const kept = stored.find((x) => x.id === m.id), added = addedAt(m.id);
      return !inherited[m.id] && serves(m) && !!kept && !current.mealMoves?.[m.id] && text(kept) === text(m) && !!added && today(added) && added > miss.from;
    });
    if (heir) hand(miss, heir, addedAt(heir.id)!);
  }
  return { removed, inherited };
}

/** The fields to write for a schedule edited here (updateDoc), or the whole
 *  document when there's no schedule yet (`create`). Throws ChangedElsewhere. */
export function feedingChanges(opened: Schedule, mine: NonNullable<Schedule>, current: Schedule, deleteField: () => unknown, now: Date = new Date(),
  tz?: string, servedToday: (r: MealRepeat) => boolean = () => true, fed: ReadonlySet<string> = new Set()):
  { create?: Record<string, unknown>; update?: Record<string, unknown> } {
  if (!current) {
    if (opened && (opened.scheduleItems || []).length) throw new ChangedElsewhere("the feeding schedule");
    const days = Object.fromEntries(Object.entries(mine.mealDays || {}).filter(([, r]) => r));
    return { create: {
      feedingInfo: { foodName: "", defaultPortion: "", ...(mine.feedingInfo || {}) },
      scheduleItems: (mine.scheduleItems || []).map(stored),
      ...(Object.keys(days).length ? { mealDays: days } : {}),
      // when each meal was added (the app's `mealAdded`): a meal added after its time
      // today isn't Overdue that day, nor "Not done" on earlier sit days
      ...((mine.scheduleItems || []).length ? { mealAdded: Object.fromEntries((mine.scheduleItems || []).map((m) => [m.id, now])) } : {}),
    } };
  }
  const changes: Record<string, unknown> = {};
  const o = opened || {}, c = current;

  // Food info, field by field
  const keys = new Set([...Object.keys(o.feedingInfo || {}), ...Object.keys(mine.feedingInfo || {})]);
  for (const k of keys) {
    const before = (o.feedingInfo as Record<string, unknown> | undefined)?.[k];
    const edited = (mine.feedingInfo as Record<string, unknown> | undefined)?.[k];
    const now = (c.feedingInfo as Record<string, unknown> | undefined)?.[k];
    if (same(edited, before) || same(edited, now)) continue;
    if (!same(now, before)) throw new ChangedElsewhere("the food info");
    changes[`feedingInfo.${k}`] = edited ?? "";
  }

  // Meals one by one (the app's FeedingStore.mergedChanges)
  const atOpen = new Map((o.scheduleItems || []).map((m) => [m.id, stored(m)]));
  const mineById = new Map((mine.scheduleItems || []).map((m) => [m.id, stored(m)]));
  const merged: Meal[] = [];
  for (const cur of (c.scheduleItems || []).map(stored)) {
    const before = atOpen.get(cur.id);
    if (!before) { merged.push(cur); continue; }                 // added elsewhere: kept
    const edited = mineById.get(cur.id);
    if (!edited) {                                              // removed here
      if (!same(before, cur)) throw new ChangedElsewhere(mealLabel(cur));
      continue;
    }
    if (same(edited, before) || same(edited, cur)) merged.push(cur);
    else if (same(before, cur)) merged.push(edited);
    else throw new ChangedElsewhere(mealLabel(cur));
  }
  const currentIds = new Set((c.scheduleItems || []).map((m) => m.id));
  for (const m of mine.scheduleItems || []) {
    if (atOpen.has(m.id) && !currentIds.has(m.id) && !same(stored(m), atOpen.get(m.id))) throw new ChangedElsewhere(mealLabel(m));
    if (!atOpen.has(m.id)) {                                     // added here
      merged.push(stored(m));
      if (!currentIds.has(m.id)) changes[`mealAdded.${m.id}`] = now;
    }
  }
  if (!same(merged, (c.scheduleItems || []).map(stored))) {
    // In clock order, as the app lists them (list 63 O5, O4 finding 3; the medication
    // times since review fl62 #iii-2). Only in a save that changes the list: one stored
    // out of order is not rewritten by a save that changes nothing.
    const clock = (m: Meal) => timeInput(m.time as never, tz);
    changes.scheduleItems = merged.map((m, i) => ({ m, i })).sort((a, b) => clock(a.m).localeCompare(clock(b.m)) || a.i - b.i).map((x) => x.m);
    // Old stamps of meals on no copy of the list go with this save (review fl59 #18),
    // two days after the meal was removed (review fl60 #17a)
    const keep = new Set([...atOpen.keys(), ...mineById.keys(), ...currentIds]);
    const noted = c.mealRemoved && typeof c.mealRemoved === "object" && !Array.isArray(c.mealRemoved) ? c.mealRemoved : {};
    const removedAt = (id: string) => readStamp(noted[id])?.at ?? null;
    const stampAt = (v: unknown) => readStamp(v)?.at ?? null;
    for (const id of staleStamps(c.mealMoves, stampAt, keep, now, removedAt)) changes[`mealMoves.${id}`] = deleteField();
    for (const id of staleStamps(c.mealAdded, when, keep, now, removedAt)) changes[`mealAdded.${id}`] = deleteField();
    for (const id of staleStamps(noted, stampAt, keep, now)) changes[`mealRemoved.${id}`] = deleteField();
    // A meal back on the list (a copy that hadn't seen its removal put it back): its note goes
    for (const id of Object.keys(noted)) if (currentIds.has(id) && mineById.has(id) && PLAIN_ID.test(id)) changes[`mealRemoved.${id}`] = deleteField();
    // The meals removed here, and the miss one of them leaves (review fl60 #11)
    const edit = mealRemovals(o, mine, c, now, tz, servedToday, fed);
    for (const [id, note] of Object.entries(edit.removed)) if (PLAIN_ID.test(id)) changes[`mealRemoved.${id}`] = note;
    for (const [id, move] of Object.entries(edit.inherited)) changes[`mealMoves.${id}`] = move;
  }

  // Which days, meal by meal
  const ids = new Set([...Object.keys(o.mealDays || {}), ...Object.keys(mine.mealDays || {})]);
  for (const id of ids) {
    const before = o.mealDays?.[id] ?? null, edited = mine.mealDays?.[id] ?? null, now = c.mealDays?.[id] ?? null;
    if (same(edited, before) || same(edited, now)) continue;
    if (!same(now, before)) throw new ChangedElsewhere(mealLabel((c.scheduleItems || []).find((m) => m.id === id) || mineById.get(id)));
    changes[`mealDays.${id}`] = edited ?? deleteField();
  }
  return { update: changes };
}

// --- medications ------------------------------------------------------------

export type Medication = {
  id: string; petId?: string; medicationName?: string; dosage?: string; frequency?: string;
  scheduledTimes?: (Stamp | Date)[]; startDate?: Stamp | Date; endDate?: Stamp | Date | null; notes?: string; isActive?: boolean;
  timesZone?: string; // the zone the stored times are on (set by the server)
  // when each dose time was put on it, by `timeKey`: { at, from? } (`from`: the old time of a
  // moved dose). A bare time is list 59's shape: the app doesn't read it (it can't say whether it was a move).
  timesAdded?: Record<string, Stamp | Date | TimeStamp>;
  /** The times taken off it in the last two days: `{ at, from? }` (the app's `timesRemoved`) */
  timesRemoved?: Record<string, TimeStamp>;
  /** When Stop Giving It (or the app's Active switch) paused it */
  pausedAt?: Stamp | Date;
  /** Its past pauses, `{ from, to }` each (list 83 D12): a dose due inside one is excused */
  pauses?: unknown;
};

/** The times a resume stamps (the app's LateRule.resumeStamped; list 83 D12, review fl59 #6):
 *  those added by the same save, and those whose last time before `now` fell inside the
 *  pause, so a dose missed before the pause stays missed. The pause itself goes in `pauses`.
 *  No `pausedAt` (paused before 2026-12-08): every time, as before. */
export function resumeStamped(mineKeys: string[], added: string[], pausedSince: Date | null, now: Date, zone?: string): string[] {
  if (!pausedSince) return mineKeys;
  return mineKeys.filter((k) => {
    if (added.includes(k)) return true;
    const hhmm = `${k.slice(0, 2)}:${k.slice(2)}`;
    const today = timeAt(hhmm, undefined, now, zone);
    // Yesterday from today's noon: now - 24 h lands two days back in the first hour
    // after a 23-hour day (review fl83 c-6); the app steps back one calendar day
    const noon = timeAt("12:00", undefined, now, zone);
    const yesterday = new Date((noon ? noon.getTime() : now.getTime()) - 86400000);
    const last = today && today.getTime() <= now.getTime() ? today : timeAt(hhmm, undefined, yesterday, zone);
    return !!last && last.getTime() >= pausedSince.getTime();
  });
}
/** The key of a dose time in a medication's `timesAdded` (the app's LateRule.timeKey):
 *  its clock time on the clock the times are listed on, "0800" */
export const timeKey = (t: Stamp | Date | undefined, zone?: string): string => timeInput(t, zone).replace(":", "");
const MED_FIELDS = ["medicationName", "dosage", "frequency", "scheduledTimes", "startDate", "endDate", "notes", "isActive"] as const;

/** A new medication, every field the app expects */
export function newMedication(petId: string, m: Omit<Medication, "id" | "petId">, id = newId(), now = new Date()): Medication & Record<string, unknown> {
  return {
    id, petId,
    medicationName: (m.medicationName || "").trim(), dosage: (m.dosage || "").trim(),
    frequency: pickableFrequency(m.frequency) || "Daily",
    scheduledTimes: m.scheduledTimes || [], startDate: m.startDate || new Date(),
    ...(m.endDate ? { endDate: m.endDate } : {}),
    notes: (m.notes || "").trim(), isActive: m.isActive !== false,
    // When it was added, as the app saves it (a dose from before then isn't "Overdue" or "Not done")
    createdAt: now,
  };
}

/** A save's `timesAdded` / `timesRemoved` (whole maps, as `medicationChanges` builds them) as
 *  writes of single keys against `current`, the copy they were worked out from: each key whose
 *  stamp differs becomes `timesAdded.<key>` (deleted when gone). Written whole, a save from a
 *  stale copy (offline, the cache's) dropped a stamp or a removal note another phone wrote
 *  meanwhile (review fl66 i-2, list 67 #6; the app's LateRule.keyWrites). A key only the server
 *  has stays: one on a time not listed is read by no reader and goes with a later save.
 *  `dropped`: the keys of the times the save takes off (`timesTaken`). */
export function stampKeyWrites(changes: Record<string, unknown>, current: Medication | null, deleteField: () => unknown, now: Date = new Date(),
  dropped: string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = { ...changes };
  for (const name of ["timesAdded", "timesRemoved"] as const) {
    const target = changes[name];
    const isMap = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date) && !("toDate" in (v as object));
    const raw = current?.[name];
    // Keys as the writers make them ("0800"): any other can't be a field path segment safely
    const key = /^\d{4}$/;
    // A stored value that isn't a map (null, from a hand edit) may be a stale copy's (offline, the
    // cache's): another phone may have written a map there since. So it is never written whole (that
    // dropped such a map: review fl68 L-2, fl69 L-3): stamps to add go key by key (a key write turns a
    // stored null into a map of that key, and keeps a map that is there now), the keys of the times
    // this save takes off (`dropped`, timesAdded only) are deleted key by key (review fl69 L-2; on a
    // null the delete leaves the null), and nothing else: the rules let an untouched null stay
    // (list 70 #6-8, as the app's LateRule.fieldWrite).
    if (raw !== undefined && !isMap(raw)) {
      for (const k of Object.keys(out)) if (k.startsWith(name + ".")) delete out[k];
      delete out[name];
      const adds = isMap(target) ? Object.entries(target as Record<string, unknown>).filter(([k]) => key.test(k)) : [];
      for (const [k, v] of adds) out[`${name}.${k}`] = v;
      if (name === "timesAdded") for (const k of dropped) if (key.test(k) && !(`${name}.${k}` in out)) out[`${name}.${k}`] = deleteField();
      continue;
    }
    if (!isMap(target)) continue;
    const stored: Record<string, unknown> = isMap(raw) ? raw as Record<string, unknown> : {};
    delete out[name];
    for (const [k, v] of Object.entries(target as Record<string, unknown>)) if (key.test(k) && !same(v, stored[k])) out[`${name}.${k}`] = v;
    // A removal note dropped only for its age is left, not deleted (list 67 O5, review ii-1): a stale
    // copy's old note may since have been written anew by another phone (8:00 put back and taken off
    // again), and the delete lost that miss. Readers read only the day's notes; past 100 notes in the
    // copy the old ones are deleted, so the map stays under the rules' 200.
    const expired = (k: string) => {
      const note = readStamp(stored[k]);
      return name === "timesRemoved" && Object.keys(stored).length <= 100 && !!note && now.getTime() - note.at.getTime() > STAMP_KEEP_MS;
    };
    for (const k of Object.keys(stored)) if (key.test(k) && !(k in (target as Record<string, unknown>)) && !expired(k)) out[`${name}.${k}`] = deleteField();
  }
  return out;
}

/** The keys of the times an edit takes off: on the opened copy, not on the saved one */
export function timesTaken(opened: Medication, mine: Medication, zone?: string): string[] {
  const keys = (m: Medication) => (m.scheduledTimes || []).map((t) => timeKey(t, zone)).filter(Boolean);
  const mineKeys = keys(mine);
  return [...new Set(keys(opened).filter((k) => !mineKeys.includes(k)))].sort();
}

/** The fields to write for a medication edited here. Throws ChangedElsewhere.
 *  Stop Giving It also saves when (`pausedAt`), as the app does: its Sit Report lists the
 *  doses up to then; turning it back on clears that (review fl57 #20).
 *  A save that adds a time or moves a dose, or turns it back on, says when each such
 *  time was put on it (`timesAdded`, as the app does; `zone`: the clock the times are
 *  listed on): the app doesn't call a dose Overdue that was set up after its time
 *  that day (review fl58 #15); a moved dose keeps its old time (`from`), so one already
 *  missed stays missed (review fl59 #20). Stamps of times no longer on it are dropped,
 *  also by a save that only removes (review fl60 #16).
 *  Each time taken off is noted in `timesRemoved` as `{ at, from? }` (review fl60 #11, the
 *  app's LateRule.timeEdit), `from` being the moment its dose was owed when that had
 *  passed. A miss noted so is handed on, as a move's `from`, to a time added later that
 *  day (the same clock time first, else in clock order: "remove 8:00, save, add 8:00
 *  back"), or to a time added earlier that day, after the miss, that carries no old time
 *  yet ("add 9:00, save, remove 8:00"). Handed on, the note loses its `from`. A note goes
 *  when its time is back on the medication (keeping only its `fromKey` and `at`, for a chain
 *  of moves through it, review fl63 i-4), after two days, or as the oldest past 100.
 *  Each move, and each time that takes a miss over, keeps the old key (`fromKey`), and a
 *  removal note the key its time had been moved from that day, so Today follows a log at
 *  an old time to its dose (`doseLinks`, list 63 O1, the app's LateRule.timeEdit). */
export function medicationChanges(opened: Medication, mine: Medication, current: Medication | null, deleteField: () => unknown, now = new Date(), zone?: string,
  arrayUnion?: (...entries: unknown[]) => unknown): Record<string, unknown> {
  if (!current) throw new ChangedElsewhere(`${opened.medicationName || "this medication"} (it was removed)`);
  const changes: Record<string, unknown> = {};
  for (const k of MED_FIELDS) {
    const before = opened[k], edited = mine[k], now = current[k];
    if (same(edited, before) || same(edited, now)) continue;
    // The stored frequency as the editor shows it (" weekly " opens as Weekly) is no edit:
    // another phone's change to it is kept, not refused (list 63 O5, review ii-1); unchanged
    // elsewhere, the save still writes it as its label
    if (k === "frequency" && !same(now, before) && pickableFrequency(before) && pickableFrequency(edited) === pickableFrequency(before)) continue;
    if (!same(now, before)) throw new ChangedElsewhere(current.medicationName || "this medication");
    changes[k] = edited === undefined || edited === null ? (k === "endDate" ? deleteField() : "") : edited;
  }
  // Text no app writes, other than the stored text kept (the editor offers it as it was)
  if (changes.frequency !== undefined) changes.frequency = pickableFrequency(changes.frequency) || "Daily";
  if (changes.isActive === false) changes.pausedAt = now;
  else if (changes.isActive === true) changes.pausedAt = deleteField();
  const resumed = changes.isActive === true;
  // Turned back on: the pause is recorded, `{ from, to }` (list 83 D12), appended so a
  // pause another phone recorded stays (without arrayUnion, as tests call it: the list whole)
  const pausedSince = resumed ? toDate(current.pausedAt as Stamp) : null;
  if (pausedSince) {
    // A browser whose clock is behind the pausing phone ends the pause where it began,
    // not nowhere, so the doses aren't read as missed (review fl85 c-7)
    const entry = { from: pausedSince, to: pausedSince.getTime() > now.getTime() ? pausedSince : now };
    changes.pauses = arrayUnion ? arrayUnion(entry) : [...(Array.isArray(current.pauses) ? current.pauses : []), entry];
  }
  if (resumed || Array.isArray(changes.scheduledTimes)) {
    const keys = (m: Medication) => (m.scheduledTimes || []).map((t) => timeKey(t, zone)).filter(Boolean);
    const mineKeys = keys(mine), known = new Set([...keys(opened), ...keys(current)]);
    const added = mineKeys.filter((k) => !known.has(k)).sort();
    const taken = timesTaken(opened, mine, zone);
    const storedMap = current.timesAdded && typeof current.timesAdded === "object" && !Array.isArray(current.timesAdded) ? current.timesAdded : {};
    const storedGone = current.timesRemoved && typeof current.timesRemoved === "object" && !Array.isArray(current.timesRemoved) ? current.timesRemoved : {};
    const today = (d: Date) => d.getTime() <= now.getTime() + SLACK_MS && dayKey(d, zone) === dayKey(now, zone);
    const momentOf = (k: string) => timeAt(`${k.slice(0, 2)}:${k.slice(2)}`, undefined, now, zone);
    const fromOf = (k: string, old: Date, to?: Date | null) => {
      const was = storedMap[k];
      return movedFrom(old, was && typeof was === "object" && "at" in was ? was : undefined, now, zone, to);
    };
    type Out = { at: Date | Stamp; from?: Date | Stamp; fromKey?: string };
    // The key a time taken off now had been moved from today: kept on its removal note (list 63 O1)
    const movedHereFrom = (k: string) => { const s = readStamp(storedMap[k]); return s && today(s.at) ? s.fromKey : undefined; };
    const withKey = (o: Out, fromKey?: string): Out => (fromKey ? { ...o, fromKey } : o);
    const out: Record<string, unknown> = Object.fromEntries(Object.entries(storedMap).filter(([k]) => mineKeys.includes(k)));
    const gone: Record<string, Out> = {};
    for (const [k, v] of Object.entries(storedGone)) {
      const note = readStamp(v);
      if (note && now.getTime() - note.at.getTime() <= STAMP_KEEP_MS) gone[k] = withKey({ at: note.at, ...(note.from ? { from: note.from } : {}) }, note.fromKey);
    }
    for (const k of resumed ? resumeStamped(mineKeys, added, pausedSince, now, zone) : added) out[k] = { at: now };
    if (resumed) for (const k of taken) gone[k] = { at: now };
    else {
      // Times taken away and others put on in one save are doses moved, paired in clock
      // order: each new one keeps the old time (review fl59 #20)
      added.slice(0, taken.length).forEach((k, i) => {
        gone[taken[i]] = withKey({ at: now }, movedHereFrom(taken[i]));
        const old = momentOf(taken[i]);
        // An old key that can't be read (review fl60 #14; none is written) leaves the
        // new time as added, on purpose, as the app (LateRule.timeEdit): read as late,
        // a dose given at the old time would be Overdue with no old time to find its log by
        if (!old) return;
        const from = fromOf(taken[i], old, momentOf(k));
        out[k] = withKey(from ? { at: now, from } : { at: now }, taken[i]);
      });
      // Added only: takes over a miss noted at a removal earlier today
      let owed = Object.keys(gone).filter((k) => {
        const note = gone[k] as { at: Date; from?: Date };
        return !!note.from && today(note.at) && note.from < note.at && (!mineKeys.includes(k) || added.includes(k));
      }).sort();
      let heirs = added.slice(taken.length);
      for (const k of heirs) if (owed.includes(k)) {
        out[k] = withKey({ at: now, from: gone[k].from }, gone[k].fromKey);
        owed = owed.filter((x) => x !== k);
        heirs = heirs.filter((x) => x !== k);
      }
      heirs.slice(0, owed.length).forEach((k, i) => {
        out[k] = { at: now, from: gone[owed[i]].from, fromKey: owed[i] };
        gone[owed[i]] = withKey({ at: gone[owed[i]].at }, gone[owed[i]].fromKey);
      });
      // Removed only: noted, with the miss it leaves unless a time added earlier today,
      // after that miss, takes it over
      for (const k of taken.slice(added.length)) {
        const old = momentOf(k), from = old ? fromOf(k, old) : undefined;
        let owes = from && from < now ? from : undefined;
        if (owes) {
          const heir = Object.keys(out).filter((x) => {
            const stamp = readStamp(out[x]);
            return !added.includes(x) && !!stamp && !stamp.from && today(stamp.at) && stamp.at > owes!;
          }).sort()[0];
          // An heir moved ahead of time earlier today keeps its own old key: the miss is
          // linked by `from` (review fl63 i-3, the app's LateRule.timeEdit)
          if (heir) { out[heir] = { at: (out[heir] as Out).at, from: owes, fromKey: readStamp(out[heir])?.fromKey || k }; owes = undefined; }
        }
        gone[k] = withKey(owes ? { at: now, from: owes } : { at: now }, movedHereFrom(k));
      }
    }
    // A time back on the medication keeps of its note only what a chain of moves through
    // it needs, its old key and when (review fl63 i-4: deleting it cut the chain)
    for (const k of mineKeys) {
      const note = gone[k];
      if (note && note.fromKey) gone[k] = { at: note.at, fromKey: note.fromKey };
      else delete gone[k];
    }
    const newest = Object.entries(gone).sort(([ka, a], [kb, b]) => (when(b.at)!.getTime() - when(a.at)!.getTime()) || (ka < kb ? 1 : -1)).slice(0, 100);
    const goneOut = Object.fromEntries(newest);
    if (!same(out, storedMap)) changes.timesAdded = out;
    if (!same(goneOut, storedGone)) changes.timesRemoved = goneOut;
  } else if (Object.keys(changes).length && current.timesAdded && typeof current.timesAdded === "object" && !Array.isArray(current.timesAdded)) {
    // A stamp left on a time that isn't listed (an offline phone's save from a stale copy,
    // review fl65 ii-2) goes with the next save too; the removal notes stay (list 66 #5)
    const listed = (current.scheduledTimes || []).map((t) => timeKey(t, zone)).filter(Boolean);
    const kept = Object.fromEntries(Object.entries(current.timesAdded).filter(([k]) => listed.includes(k)));
    if (Object.keys(kept).length !== Object.keys(current.timesAdded).length) changes.timesAdded = kept;
  }
  return changes;
}
