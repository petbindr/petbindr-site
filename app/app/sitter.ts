// Sitter mode on petbindr.com/app (2026-11-20): for someone with a PetBindr
// account whom owners share pets with (a pro sitter on Android, "Jess" in the
// 2026-11-14 panel review). Plain TypeScript so scripts/sitter-test.mts can
// import it. Same rules as the iPhone app (Models/PetShare.swift, PetStore,
// SitterClients.swift): a share counts while it's active and within its dates,
// can be opened read-only from a week before it starts, and its switches decide
// what shows. firestore.rules enforce all of this; this only decides what to show.

import type { Stamp, TodayTask, FeedingLog, MedicationLog } from "./today"; // types only: runs in node tests on its own

function toDate(v: Stamp): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  return typeof v.toDate === "function" ? v.toDate() : null;
}

/** The app's defaults for switches missing from a share (SharePermissions) */
export const PERMISSION_DEFAULTS: Record<string, boolean> = {
  canViewBasicInfo: true, canViewFoodInstructions: true, canViewQuirks: true, canViewVetInfo: true,
  canViewHealthRecords: false, canViewAllergies: true, canViewMedications: true, canViewNotes: true,
  canEdit: false, canViewEmergencyContacts: true, canViewMicrochipInfo: true, canViewLicenseInfo: false,
  canViewHouseholdAccess: false, canViewRoutines: true, canManageSits: false,
};

/** Read-only early look before the sit starts (rules: shareIsPreviewable) */
export const PREVIEW_MS = 7 * 86400000;

export type ShareDoc = {
  id: string; petId?: string; ownerId?: string; sharedWithUserId?: string; status?: string;
  startDate?: Stamp; endDate?: Stamp; permissions?: Record<string, unknown>;
  petName?: string; ownerName?: string; ownerPhone?: string; ownerNotes?: string; shareType?: string;
  /** The pet's IANA home zone when the share was sent (app, Fresh list 33): the
   *  sitter has no copy of the pet before accepting, so its days are read here */
  petTimeZone?: string;
};

export type Sit = {
  shareId: string; petId: string; ownerId: string; petName: string; ownerName: string;
  ownerPhone: string; ownerNotes: string; start: Date | null; end: Date | null; status: string;
  permissions: Record<string, boolean>;
  /** The share's petTimeZone, raw (check it with validZone before use) */
  petTimeZone?: string;
};

export function may(sit: Pick<Sit, "permissions">, key: string): boolean {
  return sit.permissions[key] ?? PERMISSION_DEFAULTS[key] ?? false;
}

export function toSit(s: ShareDoc): Sit | null {
  if (!s.petId || !s.ownerId || s.shareType === "link") return null;
  const raw = s.permissions || {};
  const permissions: Record<string, boolean> = {};
  for (const k of Object.keys(PERMISSION_DEFAULTS)) {
    permissions[k] = typeof raw[k] === "boolean" ? (raw[k] as boolean) : PERMISSION_DEFAULTS[k];
  }
  return {
    shareId: s.id, petId: s.petId, ownerId: s.ownerId,
    petName: (s.petName || "").trim() || "Pet",
    ownerName: (s.ownerName || "").trim(),
    ownerPhone: (s.ownerPhone || "").trim(),
    ownerNotes: (s.ownerNotes || "").trim(),
    start: toDate(s.startDate), end: toDate(s.endDate), status: s.status || "",
    permissions,
    ...(typeof s.petTimeZone === "string" && s.petTimeZone ? { petTimeZone: s.petTimeZone } : {}),
  };
}

/** Active and within its dates: the sitter can check things off (rules: hasActiveShare) */
export function isLive(sit: Sit, now: Date): boolean {
  return sit.status === "active" && (!sit.start || sit.start <= now) && (!sit.end || now < sit.end);
}

/** Starts within a week: the routine can be read, nothing done yet (rules: canPreview) */
export function isUpcoming(sit: Sit, now: Date): boolean {
  return sit.status === "active" && !!sit.start && now < sit.start &&
    sit.start.getTime() - PREVIEW_MS <= now.getTime() && (!sit.end || now < sit.end);
}

export function isPending(sit: Sit, now: Date): boolean {
  return sit.status === "pending" && (!sit.end || now < sit.end);
}

export type Client = {
  ownerId: string; name: string; phone: string; notes: string[];
  start: Date | null; end: Date | null; live: Sit[]; upcoming: Sit[];
};

/**
 * Sits grouped by the person who shared them, like the app's My Clients:
 * name and phone from the first share that has one, dates from the earliest
 * start to the latest end, "this time" notes without repeats. Clients with
 * something live come first, then by the sooner start, then by name.
 */
export function clientsFrom(sits: Sit[], now: Date): Client[] {
  const by = new Map<string, Client>();
  for (const sit of sits) {
    const live = isLive(sit, now);
    if (!live && !isUpcoming(sit, now)) continue;
    let c = by.get(sit.ownerId);
    if (!c) {
      c = { ownerId: sit.ownerId, name: "", phone: "", notes: [], start: null, end: null, live: [], upcoming: [] };
      by.set(sit.ownerId, c);
    }
    if (!c.name && sit.ownerName) c.name = sit.ownerName;
    if (!c.phone && sit.ownerPhone) c.phone = sit.ownerPhone;
    if (sit.ownerNotes && !c.notes.includes(sit.ownerNotes)) c.notes.push(sit.ownerNotes);
    if (sit.start && (!c.start || sit.start < c.start)) c.start = sit.start;
    if (sit.end && (!c.end || sit.end > c.end)) c.end = sit.end;
    (live ? c.live : c.upcoming).push(sit);
  }
  const list = [...by.values()];
  for (const c of list) {
    if (!c.name) c.name = "Client";
    c.live.sort((a, b) => a.petName.localeCompare(b.petName));
    c.upcoming.sort((a, b) => a.petName.localeCompare(b.petName));
  }
  return list.sort((a, b) =>
    Number(b.live.length > 0) - Number(a.live.length > 0) ||
    (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0) ||
    a.name.localeCompare(b.name));
}

/** One sit per pet: the live one if there is one (a pet can be shared twice, by two owners) */
export function sitsByPet(sits: Sit[], now: Date): Map<string, Sit> {
  const out = new Map<string, Sit>();
  for (const s of sits) {
    if (!isLive(s, now) && !isUpcoming(s, now)) continue;
    const had = out.get(s.petId);
    if (!had || (!isLive(had, now) && isLive(s, now))) out.set(s.petId, s);
  }
  return out;
}

/** "Fri, Nov 20" / "Fri, Nov 20 – Sun, Nov 22" */
/** `tz`: the pet's home zone. Share dates are days there (midnight to 11:59:59 PM,
 *  2026-12-03), so a sitter elsewhere sees the owner's days; undefined: this browser's */
export function datesText(start: Date | null, end: Date | null, tz?: string): string {
  const f = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(tz ? { timeZone: tz } : {}) });
  // An end date is stored as the moment after the last day (midnight): show the last day
  const last = end ? new Date(end.getTime() - 1) : null;
  if (start && last) return f(start) === f(last) ? f(start) : `${f(start)} – ${f(last)}`;
  if (last) return `Until ${f(last)}`;
  if (start) return `From ${f(start)}`;
  return "";
}

// MARK: - Visit report (same document as the app: SitterClients.swift VisitReports)

export type ReportItem = { pet: string; title: string; kind: "feeding" | "medication"; time: Date; detail: string };

const AMOUNT_NOTE: Record<string, string> = { some: "Ate some", none: "Didn't eat" };

/**
 * What this sitter checked off today for these pets, oldest first. Only their
 * own check-offs: a breakfast the owner gave before leaving isn't this visit's work.
 */
export function doneToday(tasks: TodayTask[], petIds: string[], uid: string,
  logs: Record<string, { feedingLogs?: FeedingLog[]; medicationLogs?: MedicationLog[] }>): ReportItem[] {
  const items: ReportItem[] = [];
  for (const t of tasks) {
    if (!t.done || !petIds.includes(t.petId) || t.done.byUserId !== uid) continue;
    if (t.kind === "feeding") {
      items.push({ pet: t.petName, title: t.title, kind: "feeding", time: t.done.at, detail: AMOUNT_NOTE[t.done.amount] || "Ate it all" });
    } else {
      const log = (logs[t.petId]?.medicationLogs || []).find((l) => l.id === t.done!.logId);
      const parts = [t.done.skipped ? "Skipped" : "", t.detail, (log?.notes || "").trim()].filter(Boolean);
      items.push({ pet: t.petName, title: t.title, kind: "medication", time: t.done.at, detail: parts.join(" · ") });
    }
  }
  return items.sort((a, b) => a.time.getTime() - b.time.getTime());
}

export const MAX_REPORT_PHOTOS = 4;

/** visitReports/{id}: exactly the keys firestore.rules allow, in the app's limits */
export function reportDoc(args: {
  uid: string; sitterName: string; ownerId: string; coOwnerIds: string[];
  pets: { id: string; name: string }[]; note: string; items: ReportItem[]; photoPaths: string[];
}, createdAt: unknown) {
  return {
    sitterId: args.uid,
    sitterName: args.sitterName.trim().slice(0, 80) || "Your sitter",
    ownerIds: [args.ownerId, ...args.coOwnerIds],
    petIds: args.pets.slice(0, 10).map((p) => p.id),
    petNames: args.pets.slice(0, 10).map((p) => p.name),
    note: args.note.trim().slice(0, 2000),
    items: args.items.slice(0, 60),
    photoPaths: args.photoPaths.slice(0, MAX_REPORT_PHOTOS),
    createdAt,
  };
}

/** Where a report photo goes (storage.rules: visit-reports/{petId}/{reportId}/{file}) */
export function reportPhotoPath(firstPetId: string, reportId: string, index: number): string {
  return `visit-reports/${firstPetId}/${reportId}/${index}.jpg`;
}

/** Fits a photo inside maxSide on its longer side, keeping its shape */
export function fitInside(width: number, height: number, maxSide = 1600): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The first number in typed text: its digits with a leading "+". Port of the app's PhoneDial
 *  (fl57 #12): stops at a letter, "/", ",", ";" or "#" once digits have begun, so
 *  "555-1234 x89" dials 5551234, not 555123489. A vanity number's letters joined to it
 *  without a space ("1-800-PET-HELP") dial as on a phone keypad; an extension with no
 *  number before it ("x89", "ext. 2") dials nothing. Letters count only while the number
 *  isn't whole yet (under 7 digits when they begin, under 10 for a further word), so
 *  "555-1234-Mom" dials 5551234; after them a "(" ends the number (review fl59 #3).
 *  No digits: "". */
const KEYPAD = "22233344455566677778889999"; // a-z
const EXT_WORDS = ["x", "ext", "extn", "extension"];
/** North American toll-free prefixes, with or without the leading 1 */
const TOLL_FREE = ["800", "833", "844", "855", "866", "877", "888"].flatMap((p) => [p, "1" + p]);
/** Where the 7 vanity letters starting at `start` end: words joined by spaces, "-" or ".",
 *  ASCII letters only, stopping at an extension word and at the word that completes the number
 *  ("(800) PET-CARE or 555-1234"). null when the words don't make exactly 7. */
function vanityEnd(chars: string[], start: number): number | null {
  let j = start;
  let letters = 0;
  let end = start;
  while (j < chars.length && letters < 7) {
    let k = j;
    while (k < chars.length && /[A-Za-z]/.test(chars[k])) k++;
    if (k === j) break;
    if (EXT_WORDS.includes(chars.slice(j, k).join("").toLowerCase())) break;
    letters += k - j;
    end = k;
    j = k;
    while (j < chars.length && " -.".includes(chars[j])) j++;
  }
  if (end < chars.length && isLetter(chars[end])) return null; // a non-ASCII letter follows
  return letters === 7 ? end : null;
}
/** The most that is read, as the app's `PhoneDial.scanLimit` (review fl61 #21: the scan calls
 *  itself once per "#" or "1," and looks ahead at every gap; 2,000 "#" overflowed the stack).
 *  Longer text is read up to here, and a number that could only be found by reading right up
 *  to the cut isn't dialed: it may go on past it. */
const SCAN_LIMIT = 200;
type Scan = { ranOff: boolean };

export function phoneDigits(typed: string): string {
  // Code points, as the app reads unicode scalars. Not [...typed]: that would walk all of a long text
  const chars: string[] = [];
  let cut = false;
  for (const ch of typed) {
    if (chars.length === SCAN_LIMIT) { cut = true; break; }
    chars.push(ch);
  }
  const st: Scan = { ranOff: false };
  const out = digitsFrom(chars, 0, st);
  return cut && st.ranOff ? "" : out;
}

// What a character is, the very lists of the app's PhoneDial (review fl61 #20: `\s` and Swift's
// isWhitespace differ on U+0085 and U+FEFF, `\p{L}` and Swift's isLetter on a roman numeral and a circled letter)
const isDigit = (ch: string | undefined): boolean => ch !== undefined && ch >= "0" && ch <= "9";
const isLineBreak = (ch: string | undefined): boolean => ch !== undefined && /^[\n-\r\u0085\u2028\u2029]$/.test(ch);
/** Unicode's white space, and U+FEFF (a zero-width no-break space; it reaches text by copy and paste) */
const isSpace = (ch: string | undefined): boolean =>
  ch !== undefined && /^[\t-\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]$/.test(ch);
/** Unicode's Alphabetic: letters, and what reads as one (a roman numeral, a circled letter) */
const isLetter = (ch: string | undefined): boolean => ch !== undefined && /^\p{Alphabetic}$/u.test(ch);
/** Digits in a result, without its "+" */
const digitCount = (out: string): number => out.length - (out.startsWith("+") ? 1 : 0);

/** How many digits follow before anything but a digit, a space, "-", "." or a bracket */
function typedDigits(chars: string[], start: number): number {
  let n = 0;
  for (let k = start; k < chars.length; k++) {
    const c = chars[k];
    if (isDigit(c)) n++;
    else if (isLineBreak(c) || !(isSpace(c) || "-.()[]".includes(c))) break;
  }
  return n;
}

/** Review fl60 #19, as the app's PhoneDial, each rule kept only where every earlier case passes:
 *  - one or two digits are a label when a whole number (7 digits or more) follows them
 *    ("Apt 4, 555-1234", "24/7 line 555-1234"); with nothing after, they are dialed as before
 *    ("1 call Mom now"). Three digits are left alone: "Apt 204, 555-1234" can't be told from
 *    "911 or 555-1234".
 *  - a ":" ends a number. Under 7 digits before it are a label or a time ("Line 2:",
 *    "open 9:00-5:00") when a whole number follows; a time with none dials nothing.
 *    One or two digits before it are a label also before a short number of 3 digits or more
 *    ("Line 2: 911" dialed 2, review fl61 #19). */
function digitsFrom(chars: string[], start: number, st: Scan): string {
  const [out, end, colon] = scan(chars, start, st);
  const n = digitCount(out);
  if (n === 0) return "";
  if (colon && n < 7) {
    let k = end + 1;
    let time = false;
    while (isDigit(chars[k])) { k++; time = true; } // the minutes of "9:00"
    const rest = digitsFrom(chars, k, st);
    if (digitCount(rest) >= 7) return rest;
    if (!time && n < 3 && !out.startsWith("+") && digitCount(rest) >= 3) return rest;
    return time ? "" : out;
  }
  if (n < 3 && !out.startsWith("+")) {
    // "24/7 859-555-1234": the "/7" belongs to the label too (it dialed 78595551234).
    // Not before a ":" ("3/9:00" is a time), and only when a whole number follows
    if (chars[end] === "/") {
      let j = end + 1;
      while (isDigit(chars[j])) j++;
      if (j - end - 1 >= 1 && j - end - 1 <= 2 && chars[j] !== ":") {
        const rest = digitsFrom(chars, j, st);
        if (digitCount(rest) >= 7) return rest;
      }
    }
    const rest = digitsFrom(chars, end, st);
    if (digitCount(rest) >= 7) return rest;
  }
  return out;
}

/** Opening hours typed after a whole number and a space (review fl61 #19; they were dialed on:
 *  "859-555-1234 9-5" as 859555123495). Only the forms no number is written in:
 *  - one or two digits with a letter stuck to them ("24h", "8am-5pm");
 *  - "24/7";
 *  - one digit, a dash, one digit, and no more of a number after it ("9-5").
 *  Two-digit hours ("10-6", "8-17") are left: "8 495 123 45-67" is how a number is written. */
function hoursFollow(chars: string[], start: number): boolean {
  let j = start;
  while (isDigit(chars[j])) j++;
  const n = j - start;
  if ((n !== 1 && n !== 2) || j >= chars.length) return false;
  if (isLetter(chars[j])) return true;
  if (n === 2 && chars[start] === "2" && chars[start + 1] === "4" && chars[j] === "/" && chars[j + 1] === "7") return !isDigit(chars[j + 2]);
  if (n === 1 && (chars[j] === "-" || chars[j] === "\u2013") && isDigit(chars[j + 1])) {
    const after = chars[j + 2];
    return !(isDigit(after) || after === "-" || after === "." || after === "\u2013");
  }
  return false;
}

/** A whole North American number: ten digits from 2-9, or eleven with a leading 1 ("+1" too), as
 *  the app's PhoneDial. Other countries' numbers vary in length, so a short group after them is still read. */
function isWhole(out: string): boolean {
  const d = out.startsWith("+") ? out.slice(1) : out;
  if (d.length === 11) return d[0] === "1";
  return d.length === 10 && !out.startsWith("+") && d[0] !== "0" && d[0] !== "1";
}

const DASHES = "-\u2010\u2011\u2012\u2013\u2014\u2015\u2212\ufe58\ufe63\uff0d";
/** After a whole number, one or two digits in a gap or bracket that are a note, not more of the
 *  number (review fl62 iii-5): followed by the end, a letter, a bracket, "/", what ends a number, a
 *  dash and a digit ("9-5", any dash) or a "." that ends a sentence. Not before a ":" (an hour, see
 *  above) or more digits ("7 8"). Where it looked up to, or null. */
function shortGroupEnd(chars: string[], start: number): number | null {
  let j = start;
  while (j < chars.length && ((isSpace(chars[j]) && !isLineBreak(chars[j])) || chars[j] === "(" || chars[j] === "[")) j++;
  const group = j;
  while (isDigit(chars[j])) j++;
  if (j - group !== 1 && j - group !== 2) return null;
  let k = j;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  if (k === chars.length) return k;
  const c = chars[k];
  if (isLetter(c) || isLineBreak(c) || "()[]/,;#|&".includes(c)) return k;
  if (k === j && DASHES.includes(c) && isDigit(chars[k + 1])) return k;
  if (c === "." && (k + 1 === chars.length || isSpace(chars[k + 1]))) return k;
  return null;
}

/** Whether only spaces (one at least) and then a letter come before `digit` */
function wordBefore(chars: string[], digit: number, start: number): boolean {
  let k = digit - 1;
  while (k >= start && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  return k < digit - 1 && k >= start && isLetter(chars[k]);
}

/** A "/" between an area code (3 digits from 2-9, not an N11 code like 911; a 1 may come before it)
 *  and 7 digits joined by "-" or "." is a separator: "859/555-1234" */
function slashJoins(chars: string[], i: number, out: string): boolean {
  if (i === 0 || !isDigit(chars[i - 1]) || !isDigit(chars[i + 1])) return false;
  let d = out.startsWith("+") ? out.slice(1) : out;
  if (d.length === 4 && d[0] === "1") d = d.slice(1);
  if (d.length !== 3 || d[0] === "0" || d[0] === "1" || (d[1] === "1" && d[2] === "1")) return false;
  let n = 0;
  for (let k = i + 1; k < chars.length && (isDigit(chars[k]) || chars[k] === "-" || chars[k] === "."); k++) if (isDigit(chars[k])) n++;
  return n === 7;
}

/** One number from `start`: its digits, where it ended, and whether a ":" ended it.
 *  `st.ranOff` is set when it read to the end of the text without the number having ended. */
function scan(chars: string[], start: number, st: Scan): [string, number, boolean] {
  const nothing: [string, number, boolean] = ["", chars.length, false];
  let out = "";
  let hasDigit = false;
  let hasLetters = false;
  let opened = false; // a "(" or "[" before or inside the number's digits
  let groupStart = 0; // out's length at the last space: the digits after it are one group
  let firstDigit = start; // where the number's digits began
  let i = start;
  while (i < chars.length) {
    const ch = chars[i];
    if (isDigit(ch)) {
      // digits after a vanity number's letters and a space are a note ("(800) PET-CARE 24h")
      if (hasLetters && i > start && isSpace(chars[i - 1])) break;
      if (!hasDigit) firstDigit = i;
      out += ch; hasDigit = true; i++; continue;
    }
    if (ch === "+") { if (out === "") out = "+"; i++; continue; }
    if (isLetter(ch)) {
      let j = i;
      while (j < chars.length && isLetter(chars[j])) j++;
      const word = chars.slice(i, j).join("").toLowerCase();
      if (!hasDigit) {
        // an extension word with no number before it ("x555-1234", "Dr. X 555-1234") can't be
        // told from a name or a label: nothing is dialed (review fl59 #15)
        // Only when a digit follows it: "X-ray clinic 555-1234" is a label (review fl60 #4)
        if (EXT_WORDS.includes(word)) {
          let k = j;
          while (k < chars.length && " .-:#".includes(chars[k])) k++;
          if (isDigit(chars[k])) return nothing;
        }
        out = ""; groupStart = 0; opened = false; i = j; continue; // a "+" inside the words before the number
      }
      const before = i > start ? chars[i - 1] : " ";
      const joined = /[0-9\-.]/.test(before);
      const count = digitCount(out);
      // one or two digits with a letter stuck to them are a label, not the start of a vanity
      // number: "24h vet 555-1234" dialed 244, "Apt 12B" (review fl60 #19)
      if (isDigit(before) && !hasLetters && count <= 2 && !out.startsWith("+") && !EXT_WORDS.includes(word)) {
        out = ""; hasDigit = false; groupStart = 0; opened = false; i = j; continue;
      }
      if (!joined && !hasLetters && count < 7 && !EXT_WORDS.includes(word)) {
        // letters after a space or bracket ("(800) PET-CARE"): a vanity number only after a
        // toll-free prefix, and only when 7 letters complete it, else nothing. After any other
        // digits the words are a note and the digits typed are the number: "911 if dying"
        // dialed 9114339464 and "911 emergency" nothing (review fl60 #1)
        if (!TOLL_FREE.includes(out.replace(/^\+/, ""))) break;
        const end = vanityEnd(chars, i);
        if (end === null) return nothing;
        for (const c of chars.slice(i, end).join("").toLowerCase()) if (c >= "a" && c <= "z") out += KEYPAD[c.charCodeAt(0) - 97];
        hasLetters = true;
        i = end;
        continue;
      }
      if (!joined || EXT_WORDS.includes(word) || count >= (hasLetters ? 10 : 7) || !/^[a-z]+$/.test(word)) break;
      for (const c of word) out += KEYPAD[c.charCodeAt(0) - 97];
      hasLetters = true;
      i = j;
      continue;
    }
    if (!hasDigit && ch === "#") {
      // "#12" alone: an extension or a number sign. Before a whole number it is a label
      // ("Cell # 555-1234", review fl60 #2)
      const rest = digitsFrom(chars, i + 1, st);
      return [digitCount(rest) < 7 ? "" : rest, chars.length, false];
    }
    if (ch === "*") {
      // a star code ("*67 555-1234" dialed 675551234) can't go in a tel: link, and dialing
      // without it isn't what was typed: nothing. After a whole number a star ends it;
      // elsewhere it is a bullet (review fl60 #19). A star code is one to three digits; three
      // joined by "-" or "." to more are a number ("*859-555-1234")
      if (!hasDigit) {
        let j = i + 1;
        while (isDigit(chars[j])) j++;
        const code = j - i - 1;
        if (code === 1 || code === 2 || (code === 3 && chars[j] !== "-" && chars[j] !== ".")) return nothing;
      }
      if (digitCount(out) >= 7) break;
      i++; continue;
    }
    if (hasLetters && ch === "(") break;
    if (ch === "/" && hasDigit && slashJoins(chars, i, out)) { i++; continue; } // "859/555-1234" (review fl62 iii-6)
    if (hasDigit && (isLineBreak(ch) || "/,;#|&".includes(ch))) break;
    if (hasDigit && ch === ":") {
      // "555-1234 9:00-5:00": the hour isn't part of the number
      const group = out.length - groupStart;
      if (isDigit(chars[i + 1]) && group <= 2 && groupStart > (out.startsWith("+") ? 1 : 0)) {
        // it ends after the minutes: "12 9:00 859-555-1234" dialed 008595551234
        let j = i + 1;
        while (isDigit(chars[j])) j++;
        return [out.slice(0, out.length - group), group > 0 && j - i - 1 <= 2 ? j : i, false];
      }
      return [out, i, true];
    }
    if (ch === "(" && out.startsWith("+") && digitCount(out) >= 1 && digitCount(out) <= 3 && chars[i + 1] === "0" && chars[i + 2] === ")") {
      // "+44 (0)20 7946 0958": the trunk 0 is left out after a country code
      i += 3; continue;
    }
    if ((ch === ")" || (ch === "." && isSpace(chars[i + 1]))) && !hasLetters && !opened && (out.length === 1 || out.length === 2)
      && !out.startsWith("+") && isDigit(chars[i - 1])) {
      // a list label: "2) 859-555-1234" and "2. 859-555-1234" dialed the 2 too (review fl61 #19).
      // One or two digits with a ")" or ". " right after them and no bracket opened
      // ("(1) 859-555-1234" is a country code; "1.859.555.1234" has no space), and only when a
      // whole number follows
      // Before a short number of 3 digits or more too: "1) 911" dialed 1911 (review fl62 iii-4)
      const rest = digitsFrom(chars, i + 1, st);
      if (digitCount(rest) >= 3) return [rest, chars.length, false];
      i++; continue;
    }
    if (ch === "(" && out === "" && i + 2 < chars.length && "23456789".includes(chars[i + 1]) && chars[i + 2] === ")") {
      // a bracketed one-digit label: "(2) 859-555-1234" dialed 2859... (review fl62 iii-6).
      // Not "(1)", a country code; only before a number of 3 digits or more
      const rest = digitsFrom(chars, i + 3, st);
      if (digitCount(rest) >= 3) return [rest, chars.length, false];
      opened = true;
      i++; continue;
    }
    const space = isSpace(ch);
    if (space || ch === "(" || ch === "[") {
      // A word and one or two digits before a gap are a label ("Line 2 911", "Apt 4 555-1234": they
      // dialed 2911 and 45551234) when a number of 3 digits or more follows; a 1 before ten digits
      // stays the country code ("Phone 1 859 555 1234", review fl62 iii-4)
      if (space && !hasLetters && (out.length === 1 || out.length === 2) && !out.startsWith("+") && i - firstDigit === out.length
        && wordBefore(chars, firstDigit, start)) {
        // Not a group starting with 0 ("UK 0 20 7946 0958", "Sydney 02 9876 5432": a trunk 0), nor two
        // digits before 8 digits or more ("UK 44 20 7946 0958" dialed 2079460958, a Maine number): a
        // country code typed without "+" (list 63 O5, review iii-1/2)
        const rest = digitsFrom(chars, i, st);
        if (digitCount(rest) >= 3 && !(out === "1" && digitCount(rest) === 10 && !rest.startsWith("+")) && !out.startsWith("0")
          && !(out.length === 2 && digitCount(rest) >= 8)) return [rest, chars.length, false];
      }
      if (space && digitCount(out) >= 7 && hoursFollow(chars, i + 1)) break;
      // a short group after a whole number ("859-555-1234 7 days", "(24/7)", "9 to 5") is a note
      if (isWhole(out)) {
        const end = shortGroupEnd(chars, i);
        if (end !== null) {
          if (end === chars.length) st.ranOff = true; // the group may go on past a cut
          break;
        }
      }
      // a whole number, then a gap or a bracket, then another whole number: two numbers
      // ("555-1234  555-9876", "555-1234 (555-9876)"). A gap inside one number
      // ("859  555 1234", "+44 20 7946  0958") leaves less than a whole number after it
      // (typed digits only: "+44 20 7946 0958-Desk" is one number).
      // Not after an international prefix ("+", "00", "011") while all the digits fit one
      // number, 15 after the prefix: "011 44 20 7946 0958" dialed 0114420
      const rest = typedDigits(chars, i + 1);
      const prefix = out.startsWith("+") ? 0 : out.startsWith("00") ? 2 : out.startsWith("011") ? 3 : -1;
      const oneNumber = prefix >= 0 && digitCount(out) + rest <= 15 + prefix;
      if (digitCount(out) >= 7 && rest >= 7 && !oneNumber) break;
      if (space) groupStart = out.length; else opened = true;
    }
    i++;
  }
  if (i >= chars.length) st.ranOff = true;
  if (!hasDigit) return nothing;
  // a toll-free vanity number comes to ten digits (eleven with the 1): "800-PETS-4-U" is one
  // short, and which digit is missing can't be known (review fl60 #19)
  if (hasLetters) {
    const typed = out.replace(/^\+/, "");
    const prefix = TOLL_FREE.find((p) => typed.startsWith(p));
    if (prefix && typed.length !== prefix.length + 7) return nothing;
  }
  return [out, i, false];
}

/** Whether a typed number has anything to dial (else show it as plain text) */
export function canDial(typed: string): boolean {
  return phoneDigits(typed) !== "";
}

/** "tel:" link from a typed number */
export function telHref(phone: string): string {
  return `tel:${phoneDigits(phone)}`;
}
