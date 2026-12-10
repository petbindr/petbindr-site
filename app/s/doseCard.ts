// The "Give it now" card on a sitter link's dose (Fresh list 67 #4, review fl66 O3b-1): when it
// shows and when it turns red, by the late moment the server computes with the app's late rule
// (functions/src/shared.js doseLate; the app's LateRule.isDueNow and DoseDueCard). Before, any
// passed dose not given read "Overdue": a time put on after it had passed (a 1 PM dose added at
// 2 PM) was Overdue here and not in the app, and a dose moved after it was missed was late only
// from its new time. This page computes no late moment itself: it reads `lateAt` / `lateSince`.

/** Shown from this long before the dose counts (the app's DoseDue.leadTime) */
export const GIVE_NOW_LEAD_MS = 30 * 60_000;
/** Red this long after it turns late (the app's DoseDueCard.overdue) */
export const OVERDUE_RED_AFTER_MS = 5 * 60_000;

export type DoseLate = {
  due: string;
  /** When it is late if still not given; null: not late that day. Missing: a server from before
   *  list 67, read as before (late at its time) */
  lateAt?: string | null;
  /** The time "Overdue since" names (a dose moved after it was missed: its old time) */
  lateSince?: string;
};

export type DoseCard = { giveNow: boolean; overdue: boolean; since: number };

export function doseCard(item: DoseLate, done: boolean, now: number): DoseCard {
  const due = Date.parse(item.due);
  const known = item.lateAt !== undefined;
  const lateAt = known ? (item.lateAt ? Date.parse(item.lateAt) : null) : due;
  const since = known && item.lateSince ? Date.parse(item.lateSince) : due;
  // Not late that day: no card (the app shows none); the row can still be checked off
  const giveNow = !done && lateAt !== null && since - GIVE_NOW_LEAD_MS <= now;
  const overdue = giveNow && lateAt !== null && lateAt < now - OVERDUE_RED_AFTER_MS;
  return { giveNow, overdue, since };
}

/** A dose tapped more than this long before it's due asks "Give it now?" first */
export const EARLY_DOSE_MS = 2 * 60 * 60_000;

/** The early-dose warning when the sitter taps Done ("This dose is for 2:00 PM, not now"): a dose
 *  more than EARLY_DOSE_MS ahead, unless its "Give it now" card shows (list 67 O5, review i-2: a
 *  dose moved after it was missed is Overdue from its old time, and the warning then told the
 *  sitter it was early). The app has no such warning: its card is the only cue. */
export function earlyDose(item: DoseLate, card: DoseCard | null, now: number): boolean {
  return !card?.giveNow && Date.parse(item.due) - now > EARLY_DOSE_MS;
}
