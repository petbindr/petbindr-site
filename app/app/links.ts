// Small helpers for sitter links on petbindr.com/app (SitterLinkMaker). Plain
// TypeScript so tests can import them.

/** "2026-11-12" → that day at the given hour on the pets' home clock (tz; none:
 *  the browser's). Hand-check 19 finding 4: a New York browser's link for a Los
 *  Angeles pet ended at 8:59 PM LA on the last day; the app ends it at midnight
 *  at home. */
export function dayAt(value: string, hour: number, minute = 0, tz?: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, day] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const d = tz ? wallClockIn(y, mo, day, hour, minute, tz) : new Date(y, mo, day, hour, minute);
  return isNaN(d.getTime()) ? null : d;
}

/** The instant that reads y-m-d h:mi in tz (as today.ts dateIn, its clock-change
 *  rule included; kept here so this file runs in node tests on its own) */
function wallClockIn(y: number, m: number, d: number, h: number, mi: number, tz: string): Date {
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch { return new Date(y, m, d, h, mi); }
  const wanted = Date.UTC(y, m, d, h, mi);
  const offsetAt = (t: number) => {
    const parts = f.formatToParts(new Date(t));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || "0");
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute")) - Math.floor(t / 60000) * 60000;
  };
  const before = offsetAt(wanted - 15 * 3600000), after = offsetAt(wanted + 13 * 3600000);
  const fits = (o: number) => offsetAt(wanted - o) === o;
  if (fits(before)) return new Date(wanted - before);
  if (fits(after)) return new Date(wanted - after);
  let lo = wanted - after, hi = wanted - before; // skipped time: the moment the clocks changed
  while (hi - lo > 60000) {
    const mid = lo + Math.floor((hi - lo) / 120000) * 60000;
    if (offsetAt(mid) === before) lo = mid; else hi = mid;
  }
  return new Date(hi);
}

/** The text to send with the link (same wording as the app) */
export function linkMessage(sitterName: string, petNames: string[], url: string, notes: string): string {
  const names = petNames.length <= 1 ? (petNames[0] || "the pets")
    : `${petNames.slice(0, -1).join(", ")} and ${petNames[petNames.length - 1]}`;
  const first = sitterName.trim().split(/\s+/)[0] || sitterName;
  let text = `Hi ${first}! Here's everything you need to take care of ${names}: ${url}\n\nIt opens in your browser, no app needed. You can check off feedings and meds there too.`;
  if (notes.trim()) text += `\n\nThis time: ${notes.trim()}`;
  return text;
}


// Why a link wasn't made (list 78 #1). The function's own refusals are written
// for people ("Links can last up to 30 days."), so they're shown as they are.
const REFUSALS = ["invalid-argument", "failed-precondition", "permission-denied", "unauthenticated", "not-found", "resource-exhausted"];

export function linkMakeError(e: unknown, offline: boolean): string {
  const { code, message } = (e ?? {}) as { code?: unknown; message?: unknown };
  const kind = typeof code === "string" ? code.replace("functions/", "") : "";
  // The SDK puts " [400]" after the server's message
  const said = typeof message === "string" ? message.replace(/\s*\[\d+\]$/, "") : "";
  // A request that never got an answer comes back as "internal [0]"
  if (offline || kind === "unavailable" || kind === "deadline-exceeded" || (kind === "internal" && /\[0\]$/.test(String(message)))) {
    return "Link not made: couldn't reach PetBindr. Check your connection and try again.";
  }
  // Only a real sentence: a bare "Unauthenticated" (no body) tells nobody anything
  if (REFUSALS.includes(kind) && said.includes(" ")) return said;
  return "Link not made: something went wrong. Reload the page and try again.";
}
