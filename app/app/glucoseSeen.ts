// Which medications someone takes blood glucose readings with (insulin), for the
// reading offered with a check-off on Today (list 75 #7). The app's rule
// (MedicationStore.tracksGlucose): a reading on any of the medication's logs in the
// last 90 days. Today here reads only two days of logs, so, like the app's Home
// (which reads eight), a reading seen is remembered in this browser for 90 days.
// The /s link page gets the same answer from the server (functions/src/links.js).
// No runtime imports: scripts/glucose-seen-test.mts runs it in node.

export const GLUCOSE_SEEN_KEY = "petbindr.web.glucoseSeen";
const DAYS_90_MS = 90 * 86400 * 1000;

/** The part of localStorage used here (a Map stands in for it in the test) */
export type SeenStore = { getItem(key: string): string | null; setItem(key: string, value: string): void };

type Log = { scheduleId?: string; glucose?: number | null; actualTime?: { toDate(): Date } | Date | null };

function readSeen(store: SeenStore | null): Record<string, number> {
  try {
    const parsed = JSON.parse(store?.getItem(GLUCOSE_SEEN_KEY) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "number" && Number.isFinite(v))) as Record<string, number>;
  } catch {
    return {};
  }
}

const timeOf = (v: Log["actualTime"]): number | null => {
  const d = v instanceof Date ? v : v && typeof v.toDate === "function" ? v.toDate() : null;
  return d && !isNaN(d.getTime()) ? d.getTime() : null;
};

/**
 * The medications (schedule IDs) among `scheduleIds` that take readings: a reading in
 * `logs`, or one remembered from the last 90 days. Readings seen are remembered
 * (newest per medication); entries over 90 days old are dropped.
 */
export function medsWithReadings(scheduleIds: string[], logs: Log[], now: Date, store: SeenStore | null): Set<string> {
  const seen = readSeen(store);
  let changed = false;
  for (const l of logs) {
    if (!l.scheduleId || typeof l.glucose !== "number") continue;
    const at = timeOf(l.actualTime);
    if (at === null || at > now.getTime() + 86400000) continue;
    if ((seen[l.scheduleId] ?? 0) < at) { seen[l.scheduleId] = at; changed = true; }
  }
  for (const [id, at] of Object.entries(seen)) {
    if (now.getTime() - at >= DAYS_90_MS) { delete seen[id]; changed = true; }
  }
  if (changed) {
    try { store?.setItem(GLUCOSE_SEEN_KEY, JSON.stringify(seen)); } catch { /* storage full or off */ }
  }
  return new Set(scheduleIds.filter((id) => id in seen));
}
