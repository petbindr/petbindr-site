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
  /** When the owner ended it, and why when the server did (pet_transferred, noLongerOwner, replaced) */
  revokedAt?: Stamp; updatedAt?: Stamp; revokedReason?: string;
  /** When the sitter accepted (or declined) */
  respondedAt?: Stamp;
};

export type Sit = {
  shareId: string; petId: string; ownerId: string; petName: string; ownerName: string;
  ownerPhone: string; ownerNotes: string; start: Date | null; end: Date | null; status: string;
  permissions: Record<string, boolean>;
  /** The share's petTimeZone, raw (check it with validZone before use) */
  petTimeZone?: string;
  /** When an ended share ended (revoked), and the server's reason if it ended it */
  endedAt?: Date | null; endedReason?: string;
  /** An ended share the sitter had accepted (an invite withdrawn before they answered was never theirs to lose) */
  wasAnswered?: boolean;
};

/** Why a share is gone, said once instead of silence (list 92 b; as the app's PetShareStore.endedNotices): the owner
 *  ended it, or the pet changed hands. Last 14 days, only when nothing else still shares that pet, never one a newer
 *  link replaced, never an invite withdrawn before they answered (review fl92 a-4, as Home's note in the app).
 *  Plain words, no blame. */
export function endedNotices(sits: Sit[], now: Date, seen: ReadonlySet<string>): { id: string; text: string }[] {
  const stillShared = new Set(sits.filter((s) => isLive(s, now) || isUpcoming(s, now)).map((s) => s.petId));
  return sits
    .filter((s) => s.status === "revoked" && s.wasAnswered && !seen.has(s.shareId) && !stillShared.has(s.petId) && s.endedReason !== "replaced"
      && s.endedAt && now.getTime() - s.endedAt.getTime() < 14 * 86400000)
    .sort((a, b) => (b.endedAt?.getTime() ?? 0) - (a.endedAt?.getTime() ?? 0))
    .map((s) => {
      const pet = s.petName === "Pet" ? "a pet" : s.petName, owner = s.ownerName || "The owner";
      return { id: s.shareId, text: s.endedReason === "pet_transferred" || s.endedReason === "noLongerOwner"
        ? `${pet} has a new owner, so ${owner}'s sharing with you ended.` : `${owner} ended sharing ${pet} with you.` };
    });
}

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
    ...(s.status === "revoked" ? { endedAt: toDate(s.revokedAt) ?? toDate(s.updatedAt), endedReason: s.revokedReason, wasAnswered: !!s.respondedAt } : {}),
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
/** My Clients leaves out a pet that's in memorial (as the app's does): not listed,
 *  not offered in a visit report. A copy not arrived yet counts as living. */
export function livingSits(sits: Sit[], views: Record<string, { isDeceased?: boolean }>): Sit[] {
  return sits.filter((s) => !views[s.petId]?.isDeceased);
}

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

/** Which pets to ask about (D15, list 83: each pet's contacts are its own
 *  owner's, and the server judges only the share of the pet asked about): per
 *  pet owner, a pet whose share gives the contacts (one with home access too
 *  first, a pet whose sit is on now first); then, if none of those gives home
 *  access, one pet whose share does (`homeOnly`: its answer brings the codes,
 *  not contacts). A share that gives neither is never asked about (review fl83
 *  c-1: it was refused, or its owner's contacts went missing). `views`: each
 *  pet's name and main owner. `names`: the pets whose contacts the answer is. */
export function homeInfoAsks(sits: Sit[], views: Record<string, { name?: string; ownerId?: string }>, now: Date): { petId: string; ownerId: string; names: string[]; homeOnly?: boolean }[] {
  const contacts = (s: Sit) => may(s, "canViewEmergencyContacts");
  const home = (s: Sit) => may(s, "canViewHouseholdAccess");
  const order = [...sits].sort((a, b) =>
    Number(isLive(b, now)) - Number(isLive(a, now)) ||
    Number(home(b)) - Number(home(a)));
  const by = new Map<string, { petId: string; ownerId: string; names: string[]; home: boolean }>();
  for (const s of order.filter(contacts)) {
    const petOwner = views[s.petId]?.ownerId || s.ownerId;
    const name = views[s.petId]?.name || s.petName;
    const had = by.get(petOwner);
    if (had) { if (!had.names.includes(name)) had.names.push(name); continue; }
    by.set(petOwner, { petId: s.petId, ownerId: petOwner, names: [name], home: home(s) });
  }
  const asks: { petId: string; ownerId: string; names: string[]; homeOnly?: boolean }[] =
    [...by.values()].map(({ petId, ownerId, names }) => ({ petId, ownerId, names }));
  const homeSit = [...by.values()].some((a) => a.home) ? null : order.find(home);
  if (homeSit) asks.push({ petId: homeSit.petId, ownerId: views[homeSit.petId]?.ownerId || homeSit.ownerId, names: [], homeOnly: true });
  return asks;
}

/** One owner can be asked about twice while a pet's copy hasn't arrived (the
 *  share's sender stands in for its owner), so the same list came back under two
 *  pet names (review fl85 c-4): groups with the same contacts are shown once. */
export function mergeContactGroups<C extends { name?: string; relationship?: string; phoneNumber?: string; notes?: string }>(
  groups: { names: string[]; contacts: C[] }[],
): { names: string[]; contacts: C[] }[] {
  const by = new Map<string, { names: string[]; contacts: C[] }>();
  for (const g of groups) {
    const key = JSON.stringify(g.contacts.map((x) => [x.name || "", x.relationship || "", x.phoneNumber || "", x.notes || ""]));
    const had = by.get(key);
    if (had) had.names.push(...g.names.filter((n) => !had.names.includes(n)));
    else by.set(key, { names: [...g.names], contacts: g.contacts });
  }
  return [...by.values()];
}

/** Asks the server for each of `asks`, in turn: once an answer brought the home
 *  info, the rest ask for contacts only, so one tap writes one view to the
 *  owner's access log (review fl85 c-3). A refused ask (a pet whose share gives
 *  neither) doesn't stop the others. */
export async function askOneView<A, D extends { household?: unknown; contactsOnly?: boolean }>(
  asks: A[], call: (ask: A, contactsOnly: boolean) => Promise<D>,
): Promise<({ ask: A; data: D } | { ask: A; error: { code?: string } })[]> {
  const out: ({ ask: A; data: D } | { ask: A; error: { code?: string } })[] = [];
  let haveHome = false;
  for (const ask of asks) {
    try {
      const data = await call(ask, haveHome);
      if (data.household && !data.contactsOnly) haveHome = true;
      out.push({ ask, data });
    } catch (e) {
      out.push({ ask, error: e as { code?: string } });
    }
  }
  return out;
}

/** A listener the server may refuse for a while (the sitter's copy of a pet,
 *  asked for by a browser whose clock is ahead of the 7-day preview): a refused
 *  one is dead, so `listen` is started again after `wait` ms, until it holds or
 *  the returned stop is called (review fl85 c-5). `listen` calls `refused` from
 *  its error callback. */
export function keepListening(listen: (refused: () => void) => () => void, wait = 60000, maxWait = 10 * 60000): () => void {
  let stop = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  // Each refusal waits twice as long, up to `maxWait`: one refused for good (a share
  // ended, a pet handed over) asks a few times an hour, not every minute (review fl86 c-3)
  let next = wait;
  const start = () => {
    stop = listen(() => {
      if (stopped) return;
      timer = setTimeout(start, next);
      next = Math.min(next * 2, Math.max(maxWait, wait));
    });
  };
  start();
  return () => { stopped = true; clearTimeout(timer); stop(); };
}

/** The pets' views without this one (unchanged if it isn't there): a copy deleted on the
 *  server, or one no longer open to me, takes what it said with it (review fl85 c-6, fl86 c-2) */
export function withoutView<V>(views: Record<string, V>, petId: string): Record<string, V> {
  if (!(petId in views)) return views;
  const rest = { ...views };
  delete rest[petId];
  return rest;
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

export type ReportItem = { pet: string; title: string; kind: "feeding" | "medication"; time: Date; detail: string;
  /** For the form only (each line on its pet's home clock, D48 b); not stored */
  petId: string; timeZone?: string };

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
      items.push({ pet: t.petName, title: t.title, kind: "feeding", time: t.done.at, detail: AMOUNT_NOTE[t.done.amount] || "Ate it all", petId: t.petId, timeZone: t.timeZone });
    } else {
      const log = (logs[t.petId]?.medicationLogs || []).find((l) => l.id === t.done!.logId);
      const parts = [t.done.skipped ? "Skipped" : "", t.detail, (log?.notes || "").trim()].filter(Boolean);
      items.push({ pet: t.petName, title: t.title, kind: "medication", time: t.done.at, detail: parts.join(" · "), petId: t.petId, timeZone: t.timeZone });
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
    // the stored keys only, as the app writes them (not the form's petId and timeZone)
    items: args.items.slice(0, 60).map(({ pet, title, kind, time, detail }) => ({ pet, title, kind, time, detail })),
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
/** Whether a vanity number comes to a whole number: 7 or 10 digits, a leading 1 aside ("1-212-555-MOM" dialed
 *  1212555666; list 66, review fl65 i-7). Another country's ("+44 ...") isn't checked. As the app's PhoneDial */
function vanityWhole(out: string): boolean {
  const n = vanityDigits(out);
  return n < 0 || n === 7 || n === 10;
}
/** A North American number's digits, a leading 1 aside; -1 for another country's ("+44 ...") */
function vanityDigits(out: string): number {
  if (out.startsWith("+") && !out.startsWith("+1")) return -1;
  const d = out.replace(/^\+/, "");
  return d.length - (d.startsWith("1") ? 1 : 0);
}

/** North American toll-free prefixes, with or without the leading 1 */
const TOLL_FREE = ["800", "833", "844", "855", "866", "877", "888"].flatMap((p) => [p, "1" + p]);
/** Where the 7 vanity letters (or `want`) starting at `start` end: words joined by spaces, "-" or ".",
 *  ASCII letters only, stopping at an extension word and at the word that completes the number
 *  ("(800) PET-CARE or 555-1234"). null when the words don't make exactly that many; with `overrun`, the end of
 *  the word that holds the last letter wanted when it goes on past it after a "-" or "." ("GO-PETS-NOW", not
 *  "Gate code"; list 69). */
/** Whether the list label's ")", "]" or ". " at `at` comes after its digits: right after them, after "1." for ")"
 *  ("1.) 12", "1 . ) 12"), or after spaces on the same line ("1 ) 12", "1 . 12" and "1] 12" dialed 112; list 69, review fl63 iii).
 *  As the app's PhoneDial */
function labelMarkAfterDigits(chars: string[], at: number): boolean {
  if (chars[at] === ".") { // "1 . ) 9 11": the ")" is the mark (the "." took "9 11" for a code)
    let n = at + 1;
    while (n < chars.length && isSpace(chars[n]) && !isLineBreak(chars[n])) n++;
    if (chars[n] === ")") return false;
  }
  let b = at - 1;
  while (b >= 0 && isSpace(chars[b]) && !isLineBreak(chars[b])) b--;
  if (b < 0) return false;
  if (isDigit(chars[b])) return true;
  if (chars[at] !== ")" || chars[b] !== ".") return false;
  b--;
  while (b >= 0 && isSpace(chars[b]) && !isLineBreak(chars[b])) b--;
  return b >= 0 && isDigit(chars[b]);
}
function vanityEnd(chars: string[], start: number, want = 7, overrun = false): number | null {
  let j = start;
  let letters = 0;
  let end = start;
  let joinedWord = false; // the last word came after a "-" or ".", not a space
  while (j < chars.length && letters < want) {
    joinedWord = j > start && chars[j - 1] !== " ";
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
  return letters === want || (overrun && letters > want && joinedWord) ? end : null;
}
/** The most that is read, as the app's `PhoneDial.scanLimit` (review fl61 #21: the scan calls
 *  itself once per "#" or "1," and looks ahead at every gap; 2,000 "#" overflowed the stack).
 *  Longer text is read up to here, and a number that could only be found by reading right up
 *  to the cut isn't dialed: it may go on past it. */
const SCAN_LIMIT = 200;
/** `memo`: what `digitsFrom` gave from each start, and whether that read ran off the end. It is a function of the start
 *  alone, and the label rules ask for the same start more than once: without it "Kids 2 ,3 ,3 … 911" took twice as long
 *  per label (list 67) */
type Scan = { ranOff: boolean; memo?: Map<number, [string, boolean]> };

/** An Arabic-Indic (U+0660-0669), Persian (U+06F0-06F9) or full-width (U+FF10-FF19) digit as its ASCII digit; any other
 *  character as it is. As the app's `PhoneDial.asciiDigit` */
export function asciiDigit(ch: string): string {
  const c = ch.codePointAt(0) ?? 0;
  for (const zero of [0x0660, 0x06f0, 0xff10]) if (c >= zero && c <= zero + 9) return String.fromCharCode(48 + c - zero);
  return ch;
}

export function phoneDigits(typed: string): string {
  // Code points, as the app reads unicode scalars. Not [...typed]: that would walk all of a long text
  const chars: string[] = [];
  let cut = false;
  for (const ch of typed) {
    if (chars.length === SCAN_LIMIT) { cut = true; break; }
    // Arabic-Indic, Persian and full-width digits are read as 0-9 first (list 68, review fl67 iii-6), as the app
    chars.push(asciiDigit(ch));
  }
  const st: Scan = { ranOff: false };
  const out = digitsPastNote(chars, st);
  if (isCodeLike(out) && codeBeforePlusAfterDigits(chars, out)) return "";
  if (codeJoinedToPlus(chars, out) || codeJoinedToNumber(chars, out) || fewDigitsBeforeCode(chars, out)) return "";
  return cut && st.ranOff ? "" : out;
}

/** A code's or a room's number, or a month's year, typed as one: where its word starts ("Gate 1234", "Dec 12, 2026"),
 *  its first digit, after its last one; `dated`: a month, a day and a year */
type Note = { word: number; digits: number; end: number; dated: boolean };

/** The text read around its first note (Fresh list 74 #9, review fl71 #2 to #6), then by the rules below. A note is
 *  never dialed, and the text is made plain for those rules, which know a note only as the text's first digits,
 *  before a space, "," or ";":
 *  - digits before it that are no number of their own ("Apt 3C, Code 1234, Mom 555-1234", "2 dogs. Room 205" dialed
 *    1234, 2) are left out: it is read from the note's word;
 *  - a month's day and year ("Dec 12, 2026 911" dialed 2026911) are a date: what follows is read on its own;
 *  - a ":" or a sign after a note ("Gate 1234:", "Room 205 \u2192 555 1234") reads as a ";", a dash between spaces as a space;
 *  - one or two digits between a note and a phone ("Room 205, 12 555 1234" dialed 125551234): `pastShortGroup`.
 *  As the app's PhoneDial */
function digitsPastNote(typed: string[], ran: { ranOff: boolean }): string {
  let chars = [...typed];
  const notes: Note[] = [];
  for (let i = 0; i < chars.length;) {
    if (!isDigit(chars[i])) { i++; continue; }
    const found = noteAt(chars, i);
    if (found) {
      notes.push(found);
      plainBefore(found, chars);
      if (!plainAfter(found, chars)) return "";
      i = found.end;
    } else {
      while (isDigit(chars[i])) i++;
    }
  }
  const read = (text: string[]): string => {
    const st: Scan = { ranOff: false };
    const out = digitsFrom(text, 0, st);
    if (st.ranOff) ran.ranOff = true;
    return out;
  };
  let note = notes[0];
  if (!note) return read(chars);
  if (!noDigitBefore(chars, note.word)) {
    const before = digitsFrom(chars.slice(0, note.word), 0, { ranOff: false });
    // a number of its own comes first ("911, gate 1234", "Mom 555-1234, Apt 4")
    if (digitCount(before) >= 5 || isShortCode(before)) return read(chars);
    chars = chars.slice(note.word);
    note = { word: 0, digits: note.digits - note.word, end: note.end - note.word, dated: note.dated };
  }
  if (note.dated) {
    let d = note.end;
    while (d < chars.length && !isDigit(chars[d])) d++;
    const rest = digitsPastNote(chars.slice(note.end), ran);
    if (digitCount(rest) >= 7) return pastShortGroup(rest, chars, note.end);
    return isShortCode(rest) && shortCodeAt(chars, d) === rest && !roomWordBefore(chars, d) ? rest : "";
  }
  const out = pastShortGroup(read(chars), chars, note.end);
  // a short number after a note is another note ("24/7 Apt 12 - Gate 4321"), but for a short code typed whole
  return digitCount(out) >= 7 || (isShortCode(out) && typedAlone(out, chars, note.end)) ? out : "";
}

/** Whether `code` is a run of digits of its own from `start` ("911", not "9 11"). As the app's PhoneDial */
function typedAlone(code: string, chars: string[], start: number): boolean {
  return chars.slice(start).map((ch) => (isDigit(ch) ? ch : " ")).join("").split(" ").includes(code);
}

/** The note whose first digit is `digit`, the first of its run: one to six digits after a code's or a room's word, or a
 *  year (19xx, 20xx) after a month or after a month and a day ("Dec 12 2026", "Dec 12, 2026"; from the day). Not with a
 *  letter stuck on ("Apt 3C"), nor a date's, a range's or a phone's first group ("Gate 555-1234"). As the app's PhoneDial */
function noteAt(chars: string[], digit: number): Note | null {
  const run = (p: number): number => { let e = p; while (isDigit(chars[e])) e++; return e; };
  const alone = (e: number): boolean =>
    !isLetter(chars[e]) && !(e + 1 < chars.length && (":/." + DASHES).includes(chars[e]) && isDigit(chars[e + 1]));
  const isYear = (p: number, e: number): boolean => e - p === 4 && ["19", "20"].includes(chars[p] + chars[p + 1]);
  const e = run(digit);
  const code = codeWordBefore(chars, digit);
  if (!code && !monthBefore(chars, digit)) return null;
  let start = digit - 1; // its word: past what codeWordBefore and monthBefore allow between
  while (start >= 0 && !isLetter(chars[start])) start--;
  while (start > 0 && isLetter(chars[start - 1])) start--;
  if (code) return e - digit <= 6 && alone(e) ? { word: start, digits: digit, end: e, dated: false } : null;
  if (isYear(digit, e)) return alone(e) ? { word: start, digits: digit, end: e, dated: false } : null;
  if (e - digit > 2) return null;
  // "Dec 12th, 2026" too
  let y = e;
  if (y + 1 < chars.length && ["st", "nd", "rd", "th"].includes((chars[y] + chars[y + 1]).toLowerCase())) y += 2;
  if (chars[y] === ",") y++;
  const gap = y;
  while (isSpace(chars[y]) && !isLineBreak(chars[y])) y++;
  if (y === gap && chars[gap - 1] !== ",") return null;
  const end = run(y);
  return isYear(y, end) && alone(end) ? { word: start, digits: digit, end, dated: true } : null;
}

/** A code word's "#", ":" or "=" before its digits reads as a space: the rules below know "Apt 4" as a label, but
 *  "Apt #4 859-555-1234" and "Apt: 4 859-555-1234" dialed 48595551234 (bug hunt fl80 P1). Not a month's note. As the
 *  app's PhoneDial `plainBefore` */
function plainBefore(note: Note, chars: string[]): void {
  if (note.dated || !codeWordBefore(chars, note.digits)) return;
  let k = note.word;
  while (k < note.digits && isLetter(chars[k])) k++;
  for (let j = k; j < note.digits; j++) if ("#:=".includes(chars[j])) chars[j] = " ";
}

/** Makes what comes between a note and the next digits plain: a ":" or signs (an arrow, a bullet, a star, an emoji) a
 *  ";", a dash between spaces a space. Signs need a space on one side: not a keycap's marks, nor "*67". False: the note
 *  and the digits after the dash may be a range ("Room 205 - 207 555-1234"), so nothing can be dialed. As the app's PhoneDial */
function plainAfter(note: Note, chars: string[]): boolean {
  let s = note.end;
  while (isSpace(chars[s]) && !isLineBreak(chars[s])) s++;
  if (s >= chars.length) return true;
  if (chars[s] === ":") { chars[s] = ";"; return true; }
  // the end of a sentence, as a comma ("Gate code 1234. 859-555-1234" dialed 12348595551234)
  if (chars[s] === "." && isSpace(chars[s + 1])) { chars[s] = ";"; return true; }
  if (s > note.end && fullNumberAt(chars, s)) { chars[s - 1] = ";"; return true; }
  const isSign = (ch: string): boolean => !isDigit(ch) && !isLetter(ch) && !isSpace(ch) && !(".,;:/|&#()[]+" + CURRENCY + DASHES).includes(ch);
  let e = s;
  const dash = DASHES.includes(chars[s]);
  while (e < chars.length && (dash ? DASHES.includes(chars[e]) : isSign(chars[e]))) e++;
  const spaceAfter = isSpace(chars[e]);
  // a star stuck to the digits stays ("Code 1234 *67 555-1234" dialed it all; alone "*67 555-1234" gives none)
  if (e > s && chars[e - 1] === "*" && !spaceAfter && s > note.end) { chars[note.end] = ";"; return true; }
  if (e === s || !(dash ? s > note.end && spaceAfter : spaceAfter || s > note.end)) return true;
  let d = e;
  while (isSpace(chars[d]) && !isLineBreak(chars[d])) d++;
  if (d >= chars.length || !(isDigit(chars[d]) || "+(".includes(chars[d]))) return true;
  if (dash) {
    let g = d;
    while (isDigit(chars[g])) g++;
    // (a 1 and ten digits is no range: "Apt 4 - 1 859 555 1234")
    if (g - d === note.end - note.digits && !fullNumberAt(chars, d) && isSpace(chars[g]) && digitNext(chars, g)) return false;
  }
  for (let k = s; k < e; k++) chars[k] = dash ? " " : ";";
  if (dash && fullNumberAt(chars, d)) chars[s] = ";";
  return true;
}

/** Whether what starts at `start` can only be a number of its own: a "+", a bracket or a 1, and ten digits or more
 *  ("Lockbox 0912 (859) 555-1234" dialed 0912859, "Room 205 1-800-PET-HELP" 2051800). As the app's PhoneDial */
function fullNumberAt(chars: string[], start: number): boolean {
  const one = chars[start] === "1";
  if (!("+(".includes(chars[start]) || (one && start + 1 < chars.length && !isDigit(chars[start + 1])))) return false;
  const out = digitsFrom(chars.slice(start), 0, { ranOff: false });
  return one ? digitCount(out) === 11 && out.startsWith("1") : digitCount(out) >= 10;
}

/** `out`, read after a note that ends at `end`, when it begins with one or two digits typed apart from a number typed
 *  whole: "Code 1234, 2 859-555-1234" is 8595551234, the 2 a label. "12 555 1234" may be one number (Lisbon's are
 *  written so) or a label and a local one, as may "7 859 555 1234" and "44 859 555 1234": no link. A 1 stays a
 *  country code, and groups of other lengths are left ("44 20 7946 0958"). As the app's PhoneDial */
function pastShortGroup(out: string, chars: string[], end: number): string {
  let g = end;
  while (g < chars.length && (isSpace(chars[g]) || ",;.".includes(chars[g]))) g++;
  let e = g;
  while (isDigit(chars[e])) e++;
  if (e - g < 1 || e - g > 2 || !isSpace(chars[e]) || !typedWholeAt(chars, e, true)) return out;
  const group = chars.slice(g, e).join("");
  const rest = digitsFrom(chars.slice(e), 0, { ranOff: false });
  if (digitCount(rest) < 7 || !out.endsWith(group + rest)) return out; // (read apart already: "Unit 4, 12, 555-1234")
  if (group === "1" && digitCount(rest) === 10) return group + rest;
  return ["2", "3", "4", "5", "6", "9"].includes(group) && digitCount(rest) === 10 ? rest : "";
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
/** Digits after an international prefix ("+" but not "+1", "00", "011"); -1 without one. As the app's PhoneDial */
function intlDigits(out: string): number {
  if (out.startsWith("+")) return out.startsWith("+1") ? -1 : out.length - 1;
  return out.startsWith("011") ? out.length - 3 : out.startsWith("00") ? out.length - 2 : -1;
}
const CURRENCY = "$\u00a2\u00a3\u00a5\u20ac\u20b9";
/** Digits in a result, without its "+" */
const digitCount = (out: string): number => out.length - (out.startsWith("+") ? 1 : 0);

/** Where a date ends when the first digit from `start` begins one typed with dashes or dots: month and day (either
 *  order, 1 or 2 digits each) and a year of 2 or 4 digits, the same mark twice ("12-25-2026", "25.12.26"), no digit,
 *  "+", "/" or mark joined before it, and no digit, "/" or mark and digit after it ("01-42-68-53-00" is a number).
 *  No phone number is grouped so. As the app's PhoneDial (list 70) */
function dateEnd(chars: string[], start: number): number | null {
  let d = start;
  while (d < chars.length && !isDigit(chars[d])) d++;
  if (d >= chars.length || (d > 0 && ("+/." + DASHES).includes(chars[d - 1])) || !noDigitBefore(chars, d)) return null;
  const run = (p: number): number => { let e = p; while (isDigit(chars[e])) e++; return e - p; };
  const value = (p: number, n: number): number => Number(chars.slice(p, p + n).join(""));
  const marks = "." + DASHES;
  const a = run(d);
  if (a < 1 || a > 2 || d + a >= chars.length || !marks.includes(chars[d + a])) return null;
  const mark = chars[d + a];
  const b = run(d + a + 1);
  const y0 = d + a + 1 + b;
  if (b < 1 || b > 2 || y0 >= chars.length || chars[y0] !== mark) return null;
  const y = run(y0 + 1);
  const end = y0 + 1 + y;
  if (y !== 2 && y !== 4) return null;
  if (end < chars.length && (chars[end] === "/" || (end + 1 < chars.length && marks.includes(chars[end]) && isDigit(chars[end + 1])))) {
    return null;
  }
  const m = value(d, a), n = value(d + a + 1, b);
  if (!((m >= 1 && m <= 12 && n >= 1 && n <= 31) || (m >= 1 && m <= 31 && n >= 1 && n <= 12))) return null;
  return end;
}

/** Where the comma is when only words, spaces on the same line, "." or "'" come from `start` up to it: "Elm," in
 * "1234 Elm, 859-555-1234". D34 a, list 81 O1. As the app's PhoneDial */
function commaAfterWords(chars: string[], start: number): number | null {
  let k = start;
  while (k < chars.length && (isLetter(chars[k]) || (isSpace(chars[k]) && !isLineBreak(chars[k])) || ".'\u2019".includes(chars[k]))) k++;
  return chars[k] === "," ? k : null;
}

/** Whether no digit comes before `at` in the text (list 70) */
function noDigitBefore(chars: string[], at: number): boolean {
  for (let k = 0; k < at; k++) if (isDigit(chars[k])) return false;
  return true;
}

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
  st.memo ??= new Map();
  const hit = st.memo.get(start);
  if (hit !== undefined) {
    if (hit[1]) st.ranOff = true;
    return hit[0];
  }
  const outer = st.ranOff;
  st.ranOff = false;
  const r = readFrom(chars, start, st);
  st.memo.set(start, [r, st.ranOff]);
  st.ranOff = st.ranOff || outer;
  return r;
}

function readFrom(chars: string[], start: number, st: Scan): string {
  // a date typed with dashes or dots ("Vet 12-25-2026 859 555 1234" dialed 12252026): the whole number after it, else
  // no link, as a date with "/" (list 70, review fl67 iii-6)
  // (only with no digit before it in the text: after a short label an empty read let the label be dialed ("12 Rm 911 20" dialed 12))
  const dEnd = dateEnd(chars, start);
  if (dEnd !== null) {
    const rest = digitsFrom(chars, dEnd, st);
    return digitCount(rest) >= 7 ? rest : "";
  }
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
  // three to six digits, words on the same line, then a comma and a whole number: the digits are a label ("Order
  // 4521, 859-555-1234", "Born 2019, …", "1234 Elm, …" dialed 4521, 2019, 1234; without the comma the number was
  // already read). Not a short code ("911, 555-1234") or another three-digit emergency or crisis line ("110, …",
  // "988, …"), and only digits typed as one before a number typed whole ("555-1234", "5551234", "+44 20 …").
  // D34 a, list 81 O1. As the app's PhoneDial
  if (n >= 3 && n <= 6 && !out.startsWith("+") && !isShortCode(out) && !LINE_CODES.includes(out)) {
    const comma = commaAfterWords(chars, end);
    let first = start;
    while (first < chars.length && !isDigit(chars[first])) first++;
    if (comma !== null && runAt(chars, first) === out
      && (typedWholeAt(chars, comma + 1, true) || sevenRunAt(chars, comma + 1) || plusNext(chars, comma + 1))) {
      const rest = digitsFrom(chars, comma + 1, st);
      // (that number as read: seven digits, a whole North American one or a "+" one; "555 1234 9" reads as eight)
      if (rest.startsWith("+") ? digitCount(rest) >= 7 : digitCount(rest) === 7 || isWhole(rest)) return rest;
    }
  }
  if (n < 3 && !out.startsWith("+")) {
    // "24/7 859-555-1234": the "/7" belongs to the label too (it dialed 78595551234).
    // Not before a ":" ("3/9:00" is a time), and only when a whole number follows
    if (chars[end] === "/") {
      let j = end + 1;
      while (isDigit(chars[j])) j++;
      if (j - end - 1 >= 1 && j - end - 1 <= 2 && chars[j] !== ":") {
        // a date ("Vet 12/25/2026 859-555-1234" dialed 20268595551234): the whole number after it, else no link
        // (list 68, review fl67 iii-6)
        if (chars[j] === "/" && isDigit(chars[j + 1])) {
          let y = j + 1;
          while (isDigit(chars[y])) y++;
          if ((y - j - 1 === 2 || y - j - 1 === 4) && chars[y] !== "/") {
            const rest = digitsFrom(chars, y, st);
            return digitCount(rest) >= 7 ? rest : "";
          }
        }
        const rest = digitsFrom(chars, j, st);
        if (digitCount(rest) >= 7) return rest;
        // a fraction or a pair before a shorter number is a label too, never dialed: "Kids 2/3 911" and "2/3 555"
        // dialed 2 (list 70, review fl66 ii-5)
        // (only with no digit before it in the text: after a short label an empty read let the label be dialed ("12 Rm 911 20" dialed 12))
        let f = end;
        while (f > 0 && isDigit(chars[f - 1])) f--;
        if ((digitCount(rest) > 0 || digitNext(chars, j)) && noDigitBefore(chars, f)) return "";
      }
    }
    const rest = digitsFrom(chars, end, st);
    if (digitCount(rest) >= 7) return rest;
    // "Kids 2,3 911" dialed 2 while "Kids 2 ,3 911" dialed 911: the groups a "," or "&" joins after a word are one
    // label (list 66, review fl65 i-6). After them only a whole number or a short code typed whole is dialed, never
    // the label: "Kids 2,3 555" dialed 555, "Kids 2,3,4 911" and "Kids 2,3 911 9" 2 (list 67, review fl66 ii-4/ii-5)
    if (chars[end] === "&" || chars[end] === ",") {
      const last = joinedLabelsEnd(chars, end);
      let m = end - 1;
      while (m >= 0 && isSpace(chars[m]) && !isLineBreak(chars[m])) m--;
      let d = m;
      while (d >= 0 && isDigit(chars[d])) d--;
      if (last !== null && m - d === n && labelBefore(chars, d + 1, 0)) {
        let r = last;
        while (r < chars.length && isSpace(chars[r]) && !isLineBreak(chars[r])) r++;
        if (r > last && isDigit(chars[r])) return shortCodeAt(chars, r) ?? "";
        if (r === chars.length || isLetter(chars[r]) || isLineBreak(chars[r])) return "";
        // any other sign before it ("Kids 2,3; 911", "- 911", "(911)", ": 911" dialed 2): the code, never the label
        // (list 68, review fl67 iii-4)
        return codeAfterMarks(chars, r) ?? "";
      }
    }
    // a dose after words ("2 tabs 3x 911" dialed 2): the first digits are a label too. A short code after it, and nothing
    // else short (list 68, review fl67 iii-4)
    const dose = doseLabelEnd(chars, end);
    if (dose !== null) {
      const code = codeAfterMarks(chars, dose);
      if (code !== null) return code;
    }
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
/** A local 7-digit number written as "555-1234", "555.1234" or "(555) 1234": whole as typed, so a short group
 *  after it is a note, not more of it ("555 1234 5-67" still joins; review fl66 ii-2). As the app's PhoneDial. */
function dashedSeven(chars: string[], from: number, to: number): boolean {
  return /^(\d{3}[-.]|\d{3}\) ?)\d{4}$/.test(chars.slice(from, to).join(""));
}

function isWhole(out: string): boolean {
  const d = out.startsWith("+") ? out.slice(1) : out;
  if (d.length === 11) return d[0] === "1";
  return d.length === 10 && !out.startsWith("+") && d[0] !== "0" && d[0] !== "1";
}

const DASHES = "-\u2010\u2011\u2012\u2013\u2014\u2015\u2212\ufe58\ufe63\uff0d";
/** After a whole number, one or two digits in a gap or bracket that are a note, not more of the
 *  number (review fl62 iii-5): followed by the end, a letter, a bracket, "/", what ends a number, a
 *  dash and a digit ("9-5", any dash), a "." that ends a sentence or a gap and more digits ("859 555 1234 9 11"
 *  dialed 8595551234911, list 66), a price's sign (list 67). Not before a ":" (an hour, see above) or digits stuck to it. Where it looked up
 *  to, or null. As the app's PhoneDial */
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
  if (isLetter(c) || isLineBreak(c) || ("()[]/,;#|&" + CURRENCY).includes(c)) return k;
  if (k === j && DASHES.includes(c) && isDigit(chars[k + 1])) return k;
  if (c === "." && (k + 1 === chars.length || isSpace(chars[k + 1]))) return k;
  if (k > j && isDigit(c)) return k;
  return null;
}

/** Whether a label's word comes before `digit`: spaces (one at least) and a letter; or a word and a "."
 *  ("Apt. 4 911" dialed 4911); or one or two digits that are a label themselves and "&" or ","
 *  ("Kids 2 & 3 555-1234" dialed 35551234). List 64, review fl63 iii-3/iii-7, as the app's PhoneDial */
function labelBefore(chars: string[], digit: number, start: number): boolean {
  let k = digit - 1;
  while (k >= start && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  if (k >= start + 1 && chars[k] === "." && isLetter(chars[k - 1])) return true;
  // the scan after "&" or "," starts there: the label before it is looked for in the whole text.
  // No space is needed after them ("Kids 2,3 555-1234" dialed 35551234; list 65, review fl64 ii-6)
  if (k >= 0 && (chars[k] === "&" || chars[k] === ",")) {
    let m = k - 1;
    while (m >= 0 && isSpace(chars[m]) && !isLineBreak(chars[m])) m--;
    let d = m;
    while (d >= 0 && isDigit(chars[d])) d--;
    if ((m - d === 1 || m - d === 2) && !(d >= 0 && isDigit(chars[d])) && labelBefore(chars, d + 1, 0)) return true;
  }
  if (k >= digit - 1) return false;
  return k >= start && isLetter(chars[k]);
}

/** Whether a word comes right before `digit` (after spaces or a ".", or stuck to it) that isn't a phone word or a
 *  name after "Dr": "Rm 205/555-1234" can't be told from an area code and a slash, "Vet 859/555-1234" can (list 65,
 *  review fl64 ii-4). Any other word gives no link: "Flat 205/555-1234", "Order 205/..." dialed 2055551234 while only
 *  a list of label words did (review fl65 i-1). As the app's PhoneDial */
function otherWordBefore(chars: string[], digit: number, start: number): boolean {
  let k = digit - 1;
  while (k >= start && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  if (k >= start && chars[k] === ".") k--;
  const gap = k < digit - 1;
  let w = k;
  while (w >= start && isLetter(chars[w])) w--;
  if (w >= k) return false;
  const last = chars.slice(w + 1, k + 1).join("").toLowerCase();
  if (PHONE_WORDS.includes(last)) return false;
  // "Dr. 859/555-1234" (list 66)
  if (gap && (last === "dr" || last === "doctor")) return false;
  // a name after "Dr" or "Dr." ("Dr. Lee 859/555-1234")
  let m = w;
  while (m >= start && isSpace(chars[m]) && !isLineBreak(chars[m])) m--;
  if (m < w && m >= start && chars[m] === ".") m--;
  let v = m;
  while (v >= start && isLetter(chars[v])) v--;
  if (!(m < w && v < m)) return true;
  const before = chars.slice(v + 1, m + 1).join("").toLowerCase();
  if (before === "dr" || before === "doctor") return false;
  // a name that ends in a business word ("Pet Office 859/...", "Shady Pines Kennel 859/..."; the word alone may be a
  // room's label, "Kennel 205/..."), or "no." after a phone word ("Phone no. 859/..."). List 66, review fl65 i-8
  if (gap && BUSINESS_WORDS.includes(last)) return false;
  return !(gap && ["no", "nr", "num", "number"].includes(last) && PHONE_WORDS.includes(before));
}
const BUSINESS_WORDS = ["office", "kennel", "kennels", "boarding", "daycare", "shelter", "rescue",
  "center", "centre", "grooming", "salon", "spa", "store", "shop", "pharmacy", "practice", "farm", "ranch", "care", "services"];

/** Whether a word that labels a room or a place comes right before `digit` (after spaces or a "."): a lone 1 after it is
 *  a label, not a country code ("Rm 1 4-12 555-1234" dialed 14125551234; list 66). As the app's PhoneDial */
function roomWordBefore(chars: string[], digit: number): boolean {
  let k = digit - 1;
  while (k >= 0 && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  if (k >= 0 && chars[k] === ".") k--;
  let w = k;
  while (w >= 0 && isLetter(chars[w])) w--;
  return w < k && ROOM_WORDS.includes(chars.slice(w + 1, k + 1).join("").toLowerCase());
}
/** Whether a word naming a code or a room comes right before `digit` (after spaces and a label's ".", "#", ":" or
 *  "=", in any order): "Gate code 1234", "Room #205", "Code: 1234", "Room #: 205" (":" and "=" list 71, review fl70 #2). Not words a phone's name
 *  may end in ("Office", "Kennel", "No."). As the app's PhoneDial (list 70) */
function codeWordBefore(chars: string[], digit: number, words: string[] = CODE_WORDS): boolean {
  let k = digit - 1;
  if (k >= 0 && chars[k] === "#") k--;
  while (k >= 0 && (isSpace(chars[k]) && !isLineBreak(chars[k]) || ".#:=".includes(chars[k]))) k--;
  let w = k;
  while (w >= 0 && isLetter(chars[w])) w--;
  return w < k && words.includes(chars.slice(w + 1, k + 1).join("").toLowerCase());
}
/** Code words that may also name a place with its own phone ("Front gate 555 1234", "Cabin 555 1234"; list 71) */
const PLACE_WORDS = ["gate", "cabin"];
const CODE_WORDS = ["code", "codes", "pin", "passcode", "combo", "combination", "lockbox", "gate",
  "rm", "room", "apt", "apartment", "unit", "suite", "ste", "lot", "bldg", "building", "locker", "cabin"];
const MONTH_WORDS = ["jan", "january", "feb", "february", "mar", "march", "apr", "april", "may",
  "jun", "june", "jul", "july", "aug", "august", "sep", "sept", "september", "oct", "october", "nov", "november",
  "dec", "december"];
/** Whether a month's name comes right before `digit` (after spaces or a "."): "Dec 25 859 555 1234" (list 70) */
function monthBefore(chars: string[], digit: number): boolean {
  let k = digit - 1;
  while (k >= 0 && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  if (k >= 0 && chars[k] === ".") k--;
  let w = k;
  while (w >= 0 && isLetter(chars[w])) w--;
  return w < k && MONTH_WORDS.includes(chars.slice(w + 1, k + 1).join("").toLowerCase());
}
/** Whether a month's name comes before the year at `digit`, right before it or before a day of one or two digits
 *  ("Jun 2026", "Jun 12 2026"; list 71) */
function monthYearBefore(chars: string[], digit: number): boolean {
  if (monthBefore(chars, digit)) return true;
  let k = digit - 1;
  while (k >= 0 && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  if (k >= digit - 1) return false;
  let d = k;
  while (d >= 0 && isDigit(chars[d])) d--;
  return (k - d === 1 || k - d === 2) && monthBefore(chars, d + 1);
}
const ROOM_WORDS = ["rm", "room", "apt", "apartment", "unit", "suite", "ste", "flat", "box", "ward",
  "kennel", "cage", "pen", "run", "stall", "bay", "bldg", "building", "floor", "fl", "lot", "space", "office", "door", "gate",
  "cabin", "site", "block", "no", "number", "bed", "level", "locker", "spot"];
const PHONE_WORDS = ["vet", "vets", "veterinarian", "cell", "cellphone", "mobile", "mob", "home",
  "work", "phone", "ph", "tel", "telephone", "call", "text", "txt", "main", "landline", "line", "emergency", "er", "clinic",
  "hospital", "desk", "direct", "pager", "hours", "contact", "mom", "dad", "mum", "mother", "father", "wife", "husband",
  "partner", "sister", "brother", "son", "daughter", "grandma", "grandpa", "neighbor", "neighbour", "friend", "sitter",
  "owner", "walker", "groomer", "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun", "monday",
  "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "weekdays", "weekends", "weekend", "days",
  "nights", "evenings", "am", "pm"];

/** Whether a word or digits come right before `digit` (after spaces on the same line): "Rm 911/555-1234", "Rm 1 911/..." */
function wordOrDigitsBefore(chars: string[], digit: number): boolean {
  let k = digit - 1;
  while (k >= 0 && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  if (k < 0) return false;
  return isLetter(chars[k]) || isDigit(chars[k]) || (chars[k] === "." && k >= 1 && isLetter(chars[k - 1]));
}

/** Where the fraction ends when the "." at `dot` makes a decimal ("9.11", "99.9", "0.00"): digits that no "." or
 *  dash joins to more digits before them, one or two digits after it, and no "." and digit after those
 *  ("859.555.1234", "01.42.68.53.00" and "555-1234.5" aren't decimals). Review fl65 i-3, as the app's PhoneDial */
function decimalEnd(chars: string[], dot: number): number | null {
  if (dot <= 0 || !isDigit(chars[dot - 1])) return null;
  let d = dot - 1;
  while (d >= 0 && isDigit(chars[d])) d--;
  if (d >= 1 && (chars[d] === "." || DASHES.includes(chars[d])) && isDigit(chars[d - 1])) return null;
  let j = dot + 1;
  while (isDigit(chars[j])) j++;
  if (j - dot - 1 !== 1 && j - dot - 1 !== 2) return null;
  if (chars[j] === "." && isDigit(chars[j + 1])) return null;
  return j;
}

/** Whether a list or bracket label ("1)", "1.)", "[9]", "2. ") or a label's own one or two digits ("Kids 2,3",
 *  "Rm 2"; not a lone 1, which may be a country code, unless a room's word is before it) come before `digit`: a range after them is a label too
 *  ("1) 4-12 555-1234" dialed 4125551234, review fl65 i-4). As the app's PhoneDial */
function rangeLabelBefore(chars: string[], digit: number): boolean {
  let k = digit - 1;
  while (k >= 0 && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  if (k < 1) return false;
  if ((chars[k] === ")" || chars[k] === "]") && (isDigit(chars[k - 1]) || chars[k - 1] === ".")) return true;
  if (k >= digit - 1) return false;
  if (chars[k] === "." && isDigit(chars[k - 1])) return true;
  if (!isDigit(chars[k])) return false;
  let d = k;
  while (d >= 0 && isDigit(chars[d])) d--;
  return (k - d === 1 || k - d === 2) && !(k === d + 1 && chars[k] === "1" && !roomWordBefore(chars, d + 1)) && labelBefore(chars, d + 1, 0);
}

/** Whether a dash and a digit come next, after spaces on the same line ("(1)-12"); with `most`, a group of
 *  at most that many digits that no dash or dot goes on from ("Rm 4 - 12", not "Line 2 - 911" or
 *  "Rm 1 - 1-859-555-1234"). As the app's PhoneDial */
function dashThenDigit(chars: string[], start: number, most = Infinity): boolean {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  if (k >= chars.length || !DASHES.includes(chars[k])) return false;
  k++;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  let j = k;
  while (isDigit(chars[j])) j++;
  if (j === k || j - k > most) return false;
  return most === Infinity || !(j < chars.length && (DASHES.includes(chars[j]) || chars[j] === "."));
}

/** Whether `rest`, read from `start`, is a 1 typed on its own and a whole North American number
 *  ("Suite 12 1-859-555-1234"): a two-digit label before it isn't a country code. "Germany 49 151 ..."
 *  has no gap after its 1. As the app's PhoneDial */
function oneThenWhole(chars: string[], start: number, rest: string): boolean {
  if (rest.startsWith("+") || rest.length !== 11 || !isWhole(rest)) return false;
  let k = start;
  while (k < chars.length && !isDigit(chars[k])) k++;
  return k + 1 < chars.length && chars[k] === "1" && !isDigit(chars[k + 1]);
}

// The two-digit country codes (ITU). Every other two digits start a three-digit code, or none.
// List 79. As the app's PhoneDial
const TWO_DIGIT_COUNTRY_CODES = new Set([
  "20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44", "45", "46", "47", "48", "49",
  "51", "52", "53", "54", "55", "56", "57", "58", "60", "61", "62", "63", "64", "65", "66", "81", "82", "84",
  "86", "90", "91", "92", "93", "94", "95", "98",
]);

// Whether two digits `out` before ten typed whole from `start` can't be a country code: 1 and 7 are the only
// one-digit codes, and each takes ten digits after it, so "Door 12 859-555-1234" and "Door 74 859-555-1234" are a
// label and a North American number (they dialed 128595551234; list 75). Nor two digits that are no two-digit code
// ("Door 24 859-555-1234" dialed 248595551234): as a country code's start they would take the first digit of the
// typed area code (248 is the Seychelles, whose numbers have seven digits). List 79. As the app's PhoneDial
function noCountryCode(out: string, chars: string[], start: number, rest: string): boolean {
  return !TWO_DIGIT_COUNTRY_CODES.has(out) && rest.length === 10 && typedWholeAt(chars, start);
}

// Whether the price's sign at `at` stands apart between two groups: digits, spaces on the same line, the sign, a space
// and a digit ("45 $ 911"; not "45 $911", whose price is 911). List 75. As the app's PhoneDial
function signBetween(chars: string[], at: number): boolean {
  let b = at - 1;
  while (b >= 0 && isSpace(chars[b]) && !isLineBreak(chars[b])) b--;
  return b >= 0 && b < at - 1 && isDigit(chars[b]) && isSpace(chars[at + 1]) && digitNext(chars, at + 1);
}

// Whether the "+" at `at` comes after a gap and before a digit, with one to six digits and no letters before it
function plusAfterGap(chars: string[], at: number, out: string, hasLetters: boolean): boolean {
  return !hasLetters && !out.startsWith("+") && at > 0 && isSpace(chars[at - 1]) && isDigit(chars[at + 1]);
}

// The run of digits that starts at `start`
function runAt(chars: string[], start: number): string {
  let e = start;
  while (isDigit(chars[e])) e++;
  return chars.slice(start, e).join("");
}

/** Whether `out` is a 1, an area code and an exchange typed in groups, and a group of 4 digits comes
 *  next: "1 859 555 1234" (it read as 1859555 and a second number) */
function oneAreaExchange(chars: string[], start: number, out: string): boolean {
  if (out.length !== 7 || out[0] !== "1" || out[1] === "0" || out[1] === "1") return false;
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  let j = k;
  while (isDigit(chars[j])) j++;
  return j - k === 4;
}

/** Whether the text from `start` is 3 digits typed in groups that aren't one digit each, joined by spaces or
 *  dashes ("1 12", "9-11", "99 9"): after a list label, not a short number ("9 1 1" and "911" are). As the app's PhoneDial */
function mixedGroups(chars: string[], start: number): boolean {
  const groups: number[] = [];
  let k = start;
  for (;;) {
    while (k < chars.length && ((isSpace(chars[k]) && !isLineBreak(chars[k])) || DASHES.includes(chars[k]))) k++;
    let j = k;
    while (isDigit(chars[j])) j++;
    if (j === k) break;
    groups.push(j - k);
    k = j;
  }
  return groups.length >= 2 && groups.reduce((a, b) => a + b, 0) === 3 && groups.some((g) => g > 1);
}

/** Whether a "," or "&" comes right before `digit` (after spaces on the same line). As the app's PhoneDial */
function joinedBefore(chars: string[], digit: number): boolean {
  let k = digit - 1;
  while (k >= 0 && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  return k >= 0 && (chars[k] === "&" || chars[k] === ",");
}

/** Where the labels a "," or "&" at `sep` joins end: one or two digits after each sign, spaces on the same line around
 *  it ("Kids 2,3,4 911": after the 4); null when none follows. As the app's PhoneDial */
function joinedLabelsEnd(chars: string[], sep: number): number | null {
  let end: number | null = null;
  let k = sep;
  while (chars[k] === "&" || chars[k] === ",") {
    let g = k + 1;
    while (g < chars.length && isSpace(chars[g]) && !isLineBreak(chars[g])) g++;
    let e = g;
    while (isDigit(chars[e])) e++;
    if (e - g !== 1 && e - g !== 2) break;
    end = e;
    k = e;
    while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  }
  return end;
}

/** Whether `s` is a short code dialed alone: an N11 code (911, 211...), 112, 999 or 000 (list 71). As the app's PhoneDial */
function isShortCode(s: string): boolean {
  return s.length === 3 && ((s[0] >= "2" && s[1] === "1" && s[2] === "1") || ["112", "999", "000"].includes(s));
}
/** Three-digit emergency and crisis lines that `isShortCode` doesn't dial on its own rules (Germany's and Japan's 110, 119,
 * India's 100-102 and 108, the US 988): before a comma they stay the number (D34 a, list 81 O1). As the app's PhoneDial */
const LINE_CODES = ["100", "101", "102", "108", "110", "119", "988"];
/** A short code or one of the lines above: every one gets the no-join and few-digits checks (list 92 S1, review fl91 c-1). As the app's PhoneDial */
const isCodeLike = (s: string): boolean => isShortCode(s) || LINE_CODES.includes(s);
/** Words that may come right before a short code that is meant to be dialed ("Call 911 +1 ..."). List 79 O4 */
const CODE_LEAD_WORDS = ["call", "dial", "phone", "ring", "text", "tel", "or", "and", "then", "emergency"];
/** Whether a word that names a place or a code comes right before the digits at `at` (over spaces and "#", ".",
 *  "-"; no ":" between): "Door 911", "Box 911", "No. 911", "Code - 911", "Office #911". A dial word doesn't count.
 *  List 79 O4. As the app's PhoneDial */
function labelWordBefore(chars: string[], at: number): boolean {
  let k = at - 1;
  while (k >= 0 && ((isSpace(chars[k]) && !isLineBreak(chars[k])) || "#.-".includes(chars[k]))) k--;
  const end = k + 1;
  while (k >= 0 && isLetter(chars[k])) k--;
  if (end <= k + 1) return false;
  return !CODE_LEAD_WORDS.includes(chars.slice(k + 1, end).join("").toLowerCase());
}
/** Whether the short code `code`, where it is first typed whole, has digits before it and a "+" number of 7 digits or
 *  more after a gap (spaces, or a comma and spaces): "Floor 2 911 +1 859-555-1234", "Unit 4 211 +1 …", "Dec 12 911 +1 …",
 *  "Door 2 911 +1 …" read two ways (a label and the code, or a note before the + number), so no link, as D-fl71-1
 *  (D33, list 89 O1). Checked on the result, so it only ever takes a code's link away. As the app's PhoneDial */
function codeBeforePlusAfterDigits(chars: string[], code: string): boolean {
  let i = 0;
  while (i < chars.length) {
    if (!isDigit(chars[i])) { i++; continue; }
    let e = i;
    while (e < chars.length && isDigit(chars[e])) e++;
    if (chars.slice(i, e).join("") === code) {
      let k = e;
      while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
      if (k < chars.length && chars[k] === ",") k++;
      while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
      if (k === e || k >= chars.length || chars[k] !== "+" || plusGroupDigits(chars, k) < 7) return false;
      return digitsBeforeCode(chars, i);
    }
    i = e;
  }
  return false;
}
/** Whether digits come before the short code at `at` (from the last ":" on: "Line 2: 911" is a field's name and the
 *  code), with no dial word right before the code (over spaces and "#", ".", "-", ":", ",", ";"): "Floor 2 911" yes,
 *  "Floor 2 call 911" no. D33, list 89 O1. As the app's PhoneDial */
function digitsBeforeCode(chars: string[], at: number): boolean {
  const from = chars.slice(0, at).lastIndexOf(":") + 1;
  if (!chars.slice(from, at).some((c) => isDigit(c))) return false;
  let k = at - 1;
  while (k >= 0 && (isSpace(chars[k]) || "#.-:,;".includes(chars[k]))) k--;
  const end = k + 1;
  while (k >= 0 && isLetter(chars[k])) k--;
  if (end <= k + 1) return true;
  return !CODE_LEAD_WORDS.includes(chars.slice(k + 1, end).join("").toLowerCase());
}
/** Whether `out` is a short code typed whole and then, after spaces, a line break or a comma, the digits of a "+" number
 *  read on as one number: "Floor 2, call 911 +1 859-555-1234", "Floor 2\n911 +1 ...", "Floor 2 #911 +1 ...",
 *  "Emergency (24/7) 911 +1 ..." dialed 91118595551234. No link, as D33 / D-fl71-1 (list 89 decision a, list 90 O1).
 *  Checked on the result, so it only ever takes a link away. As the app's PhoneDial */
function codeJoinedToPlus(chars: string[], out: string): boolean {
  if (out.startsWith("+") || out.length <= 3) return false;
  const code = out.slice(0, 3), rest = out.slice(3);
  if (!isCodeLike(code)) return false;
  let i = 0;
  while (i < chars.length) {
    if (!isDigit(chars[i])) { i++; continue; }
    let e = i;
    while (e < chars.length && isDigit(chars[e])) e++;
    if (chars.slice(i, e).join("") === code) {
      // Spaces, line breaks and marks between, or none: "911 +1", "911, +1", "911 (+1", "911+1" (review fl90 B1)
      let k = e;
      while (k < chars.length && (isSpace(chars[k]) || isJoinMark(chars[k]))) k++;
      if (k < chars.length && isPlus(chars[k])) {
        let plus = "";
        for (let m = k + 1; m < chars.length && plus.length < rest.length && !isPlus(chars[m]) && !isLineBreak(chars[m]); m++)
          if (isDigit(chars[m])) plus += chars[m];
        if (plus && rest.startsWith(plus)) return true;
      }
    }
    i = e;
  }
  return false;
}
/** Whether `out` is a short code or line code typed whole and then, after a gap with a space or a mark in it, the digits
 *  of a number typed without "+" read on as one number: "911 555-1234", "911 859-555-1234", "988 (859) 555-1234",
 *  "911 911 555-1234", "911（859）555-1234" dialed 9115551234, 9118595551234 and so on. No link (list 92 S1, Richard's
 *  decision fl91 a and g). Needs 7 digits after the code, or the code typed again ("911 1234" is left as it was), and not
 *  a gap of dashes or dots alone ("911-555-1234" is one number's groups). Checked on the result, so it only ever takes a
 *  link away. As the app's PhoneDial */
function codeJoinedToNumber(chars: string[], out: string): boolean {
  if (out.startsWith("+") || out.length <= 3) return false;
  const code = out.slice(0, 3), rest = out.slice(3);
  if (!isCodeLike(code)) return false;
  let i = 0;
  while (i < chars.length) {
    if (!isDigit(chars[i])) { i++; continue; }
    let e = i;
    while (e < chars.length && isDigit(chars[e])) e++;
    if (chars.slice(i, e).join("") === code) {
      let k = e, other = false;
      while (k < chars.length && (isSpace(chars[k]) || isJoinMark(chars[k]))) {
        if (!(DASHES + ".\uff0e").includes(chars[k])) other = true;
        k++;
      }
      if (other && k < chars.length && isDigit(chars[k])) {
        let n = k;
        while (n < chars.length && isDigit(chars[n])) n++;
        // The number's digits as typed, to a letter, a "+" or a new line: the result may stop after a few
        // of its groups ("911 1 859 555 1234" dialed 9111859; review fl92 a-1)
        let typed = 0, t = k;
        while (t < chars.length && (isDigit(chars[t]) || (isSpace(chars[t]) && !isLineBreak(chars[t])) || isJoinMark(chars[t]))) {
          if (isDigit(chars[t])) typed++;
          t++;
        }
        if (rest.length >= 7 || typed >= 7 || chars.slice(k, n).join("") === code) return true;
      }
    }
    i = e;
  }
  return false;
}
/** A "+", a full-width "＋", a superscript "⁺" or a small "﹢" */
const isPlus = (ch: string | undefined): boolean => ch === "+" || ch === "\uff0b" || ch === "\u207a" || ch === "\ufe62";
/** Any mark that may stand between a code and a "+" number it would be read into: not a letter, a digit, a space or a
 *  plus (list 92 S1, review fl91 c-2: full-width brackets, "、", "：", "「", "*", "<"). As the app's PhoneDial */
const isJoinMark = (ch: string | undefined): boolean =>
  ch !== undefined && !isDigit(ch) && !isLetter(ch) && !isSpace(ch) && !isPlus(ch);
/** Whether `out` is one or two digits typed before a short code that comes later in the text: "Floor 2 #911",
 *  "Floor 2, 911", "Floor 2\n911" dialed tel:2, a floor's number. No link (list 90 O1). As the app's PhoneDial */
function fewDigitsBeforeCode(chars: string[], out: string): boolean {
  if (out.startsWith("+") || out.length < 1 || out.length > 2) return false;
  let i = 0, seen = false;
  while (i < chars.length) {
    if (!isDigit(chars[i])) { i++; continue; }
    let e = i;
    while (e < chars.length && isDigit(chars[e])) e++;
    const run = chars.slice(i, e).join("");
    if (seen && isCodeLike(run)) return true;
    if (run === out) seen = true;
    i = e;
  }
  return false;
}
/** How many digits the "+" number at `at` has up to the next "+" or line break: "+12 +1 859-555-1234" has 2. List 79 O4 */
function plusGroupDigits(chars: string[], at: number): number {
  let n = 0;
  for (let k = at + 1; k < chars.length && chars[k] !== "+" && !isLineBreak(chars[k]); k++) if (isDigit(chars[k])) n++;
  return n;
}
/** The short code typed whole at the first group from `start` (after spaces on the same line): an N11 code
 *  (911, 211...), 112, 999 or 000, with no digit, or a dash or "." and a digit, after it ("911", "911/555-1234",
 *  "911 9"); else null. What may be dialed after joined labels (list 67). As the app's PhoneDial */
function shortCodeAt(chars: string[], start: number): string | null {
  let g = start;
  while (g < chars.length && isSpace(chars[g]) && !isLineBreak(chars[g])) g++;
  let e = g;
  while (isDigit(chars[e])) e++;
  if (e - g !== 3) return null;
  if ((DASHES + ".").includes(chars[e] ?? "x") && isDigit(chars[e + 1])) return null;
  const code = chars.slice(g, e).join("");
  const n11 = code[0] >= "2" && code[1] === "1" && code[2] === "1";
  return n11 || ["112", "999", "000"].includes(code) ? code : null;
}

/** After labels, the short code typed whole past spaces and signs on the same line ("; 911", " - 911", "(911)",
 *  ": 911"); "" when other digits come first, null when none do (list 68). As the app's PhoneDial */
function codeAfterMarks(chars: string[], start: number): string | null {
  let k = start;
  while (k < chars.length && ((isSpace(chars[k]) && !isLineBreak(chars[k])) || (DASHES + ".,;:&/()[]").includes(chars[k]))) k++;
  if (!isDigit(chars[k])) return null;
  return shortCodeAt(chars, k) ?? "";
}

/** Where a dose ("3x", "2X") ends when only words and spaces come before it from `start` ("tabs 3x"): one or two
 *  digits with an "x" stuck to them and no letter or digit after; else null (list 68). As the app's PhoneDial */
function doseLabelEnd(chars: string[], start: number): number | null {
  let k = start;
  while (k < chars.length && (isLetter(chars[k]) || (isSpace(chars[k]) && !isLineBreak(chars[k])))) k++;
  if (k === start) return null;
  let e = k;
  while (isDigit(chars[e])) e++;
  if ((e - k !== 1 && e - k !== 2) || (chars[e] !== "x" && chars[e] !== "X")) return null;
  if (isLetter(chars[e + 1]) || isDigit(chars[e + 1])) return null;
  return e + 1;
}

/** Where a street's name ends when one starts at `start`: a word in capitals, then one or two words of which the last
 *  is a street's ("Oak Ave", "Old Mill Rd", "N Main St."), spaces (and a ".") between; else null (list 68). As the
 *  app's PhoneDial */
function streetEnd(chars: string[], start: number): number | null {
  if (!(chars[start] >= "A" && chars[start] <= "Z")) return null;
  let k = start;
  for (let n = 0; n < 3; n++) {
    let e = k;
    while (e < chars.length && isLetter(chars[e])) e++;
    if (e === k) return null;
    if (n > 0 && STREET_WORDS.includes(chars.slice(k, e).join("").toLowerCase())) return chars[e] === "." ? e + 1 : e;
    let g = e;
    if (chars[g] === ".") g++;
    while (g < chars.length && isSpace(chars[g]) && !isLineBreak(chars[g])) g++;
    if (g === e || !isLetter(chars[g])) return null;
    k = g;
  }
  return null;
}
/** Whether the emergency code `out` is typed whole at `digit` after a word that dials ("Call 911", "Dial: 112"):
 *  the code, though a street's name (and a number) follows ("Call 911 Animal Court", "Dial 911 Then Drive"); "911 Main St" and
 *  "Vet 911 Main St" stay a street (list 69, review fl68 L-3). As the app's PhoneDial */
function codeAfterDialWord(chars: string[], digit: number, out: string): boolean {
  if (shortCodeAt(chars, digit) !== out) return false;
  let b = digit;
  while (b > 0 && ((isSpace(chars[b - 1]) && !isLineBreak(chars[b - 1])) || chars[b - 1] === ":")) b--;
  let a = b;
  while (a > 0 && isLetter(chars[a - 1])) a--;
  return DIAL_WORDS.includes(chars.slice(a, b).join("").toLowerCase());
}
const DIAL_WORDS = ["call", "dial", "phone", "ring", "text"];
const STREET_WORDS = ["st", "street", "ave", "av", "avenue", "rd", "road", "ln", "lane", "blvd",
  "boulevard", "drive", "ct", "court", "pl", "place", "way", "hwy", "highway", "pkwy", "parkway", "cir", "circle", "ter",
  "terrace", "trl", "trail", "pike"];
/** A price's currency written as a word after it ("120 USD", "45 dollars"; list 68) */
const CURRENCY_WORDS = ["usd", "eur", "gbp", "cad", "aud", "dollar", "dollars", "euro", "euros", "bucks"];

/** Whether the price's sign at `at` comes after its digits: digits before it (spaces on the same line between) and no
 *  digit stuck after it ("45$", "45€ 911"); with a space before it, only when no digit or a number typed whole comes
 *  next ("45 $", "45 $ 859-555-1234"; "911 $45" and "911 $ 45" are the code and a price). List 68. As the app's PhoneDial */
function signAfterDigits(chars: string[], at: number): boolean {
  let b = at - 1;
  while (b >= 0 && isSpace(chars[b]) && !isLineBreak(chars[b])) b--;
  if (!(b >= 0 && isDigit(chars[b])) || isDigit(chars[at + 1])) return false;
  return b === at - 1 || !digitNext(chars, at + 1) || typedWholeAt(chars, at + 1);
}

/** Where a price's own digits begin when they end right before `at` (spaces on the same line between) */
function priceStart(chars: string[], at: number): [number, number] {
  let g = at - 1;
  while (g >= 0 && isSpace(chars[g]) && !isLineBreak(chars[g])) g--;
  const last = g;
  while (g >= 0 && isDigit(chars[g])) g--;
  return [g + 1, last - g];
}

/** Whether a North American number typed as one starts at `start` (after spaces on the same line), with no digit
 *  after it: ten digits grouped 3-3-4 ("859 555 1234", "(859) 555-1234", a 1 before them too) or seven written
 *  "555-1234", "555.1234" or "(555) 1234". Not "20 7946 0958". As the app's PhoneDial */
function typedWholeAt(chars: string[], start: number, spaced = false): boolean {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  const text = chars.slice(k, k + 20).join("");
  // with `spaced`, seven digits written "555 1234" too ("Open 9 11 555 1234"; list 68)
  const m = /^(1[ .-]?)?(\(\d{3}\) ?|\d{3}[ .-]?)\d{3}[ .-]?\d{4}/.exec(text)
    ?? (spaced ? /^(\d{3}[-. ]|\(\d{3}\) ?)\d{4}/ : /^(\d{3}[-.]|\(\d{3}\) ?)\d{4}/).exec(text);
  return m !== null && !isDigit(chars[k + m[0].length]);
}

/** Whether `out` is an area code and an exchange (each from 2-9; a 1 before them aside) whose last 3 digits were typed
 *  as a group right before `at` ("859 555 PETS", "1 859-555 PETS"). As the app's PhoneDial */
function areaExchangeBefore(chars: string[], at: number, out: string): boolean {
  if (vanityDigits(out) !== 6) return false;
  const d = out.replace(/^\+?1?/, "");
  if (d.length !== 6 || d[0] < "2" || d[3] < "2") return false;
  let k = at - 1;
  while (k >= 0 && isSpace(chars[k]) && !isLineBreak(chars[k])) k--;
  let g = k;
  while (g >= 0 && isDigit(chars[g])) g--;
  return k - g === 3;
}

/** Whether a letter comes next, after spaces on the same line */
function letterNext(chars: string[], start: number): boolean {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  return isLetter(chars[k]);
}

/** Whether a "+" and a digit come next, after spaces on the same line (list 71) */
function plusNext(chars: string[], start: number): boolean {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  return k + 1 < chars.length && chars[k] === "+" && isDigit(chars[k + 1]);
}

/** Whether exactly seven digits typed as one come next, after spaces on the same line, with no digit after them,
 *  nor a "-", "." or "/" and a digit ("5551234", not "5551234-5"; list 71) */
function sevenRunAt(chars: string[], start: number): boolean {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  let e = k;
  while (e < chars.length && isDigit(chars[e])) e++;
  if (e - k !== 7) return false;
  return !(e + 1 < chars.length && "-./".includes(chars[e]) && isDigit(chars[e + 1]));
}

/** Whether a "0" comes next, after spaces on the same line (list 71) */
function zeroNext(chars: string[], start: number): boolean {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  return chars[k] === "0";
}

/** The word that comes next, after spaces on the same line, lowercased; "" when no letter does (list 71) */
function wordNext(chars: string[], start: number): string {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  let e = k;
  while (e < chars.length && isLetter(chars[e])) e++;
  return chars.slice(k, e).join("").toLowerCase();
}

/** Whether the number from `first` to `end` is seven digits typed "555 1234" (one space; no 0 or 1 first). D34 a, list 81 O1 */
function spacedSeven(chars: string[], out: string, hasLetters: boolean, first: number, end: number): boolean {
  if (hasLetters || out.length !== 7 || end - first !== 8 || out.startsWith("+") || out.startsWith("0") || out.startsWith("1")
    || chars[first + 3] !== " ") return false;
  for (let k = first; k < end; k++) if (k !== first + 3 && !isDigit(chars[k])) return false;
  return true;
}

/** Whether a group of exactly three digits comes next after spaces on the same line, and no more of a number after it
 * (spaces aside: the end, a line break, a "." with no digit after it, or anything but a digit or a dash). D34 a, list 81 O1 */
function lastGroupOfThree(chars: string[], start: number): boolean {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  let g = k;
  while (isDigit(chars[g])) g++;
  if (g - k !== 3 || k === start) return false;
  // spaces, a line break or a note may follow ("555 1234 205 " dialed all ten digits, list 85 S2), as may a
  // sentence's "."
  if (g < chars.length && DASHES.includes(chars[g])) return false;
  let m = g;
  while (m < chars.length && isSpace(chars[m]) && !isLineBreak(chars[m])) m++;
  if (m === chars.length || isLineBreak(chars[m])) return true;
  if (chars[m] === ".") return m + 1 === chars.length || !isDigit(chars[m + 1]);
  return !(isDigit(chars[m]) || DASHES.includes(chars[m]));
}

/** Whether `out` is "00" or "011" and a country code of one to three digits. List 81 O1 */
function intlPrefixAndCode(out: string): boolean {
  return out.startsWith("011") ? out.length >= 4 && out.length <= 6 : out.startsWith("00") && out.length >= 3 && out.length <= 5;
}

/** Whether a digit comes next, after spaces on the same line */
function digitNext(chars: string[], start: number): boolean {
  let k = start;
  while (k < chars.length && isSpace(chars[k]) && !isLineBreak(chars[k])) k++;
  return isDigit(chars[k]);
}

/** A "/" between an area code (3 digits from 2-9, not an N11 code like 911; a 1 may come before it)
 *  and 7 digits joined by "-" or "." is a separator: "859/555-1234". With `anyCode`, any 3 digits */
function slashJoins(chars: string[], i: number, out: string, anyCode = false): boolean {
  if (i === 0 || !isDigit(chars[i - 1]) || !isDigit(chars[i + 1])) return false;
  let d = out.startsWith("+") ? out.slice(1) : out;
  if (d.length === 4 && d[0] === "1") d = d.slice(1);
  if (d.length !== 3 || (!anyCode && (d[0] === "0" || d[0] === "1" || (d[1] === "1" && d[2] === "1")))) return false;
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
  let lettersDialed = 0; // digits in out that a vanity number's letters gave
  let opened = false; // a "(" or "[" before or inside the number's digits
  let groupStart = 0; // out's length at the last space: the digits after it are one group
  let firstDigit = start; // where the number's digits began
  let priced = false; // a price with no digit before it came before the number's digits ("Paid $9 11 555")
  let i = start;
  while (i < chars.length) {
    const ch = chars[i];
    if (isDigit(ch)) {
      // digits after a vanity number's letters and a space are a note ("(800) PET-CARE 24h")
      if (hasLetters && i > start && isSpace(chars[i - 1])) break;
      // ... and digits after a vanity number of 10 digits and a dash or dot ("859-555-PETS-911" dialed 8595557387911;
      // list 66). Stuck to the letters, or after digits among them, they are a typing slip: no link, as before
      // ("877-GO-KENNEL5", "8002PET555-1234")
      if (hasLetters && (vanityDigits(out) === 10 || vanityDigits(out) === 7) && i > start + 1 && (DASHES + ".").includes(chars[i - 1]) && isLetter(chars[i - 2])) break;
      if (!hasDigit) firstDigit = i;
      out += ch; hasDigit = true; i++; continue;
    }
    // after a whole number a "+" starts the next one (review fl60 #19)
    if (ch === "+") {
      if (out === "") out = "+";
      else if (digitCount(out) >= 7) break;
      // ... and after a gap, a "+" number of 7 digits or more after one to six digits that are no short code typed
      // whole ("Door 12 +1 859-555-1234" dialed 1218595551234): those digits are a label (list 75)
      else if (plusAfterGap(chars, i, out, hasLetters) && digitCount(digitsFrom(chars, i, st)) >= 7) {
        // a short code typed whole before it is the first number, as before a comma ("911, +1 859-555-1234"):
        // "911 +1 859-555-1234" dialed 91118595551234, "112 +44 20 7946 0958" 1124420. Only when the text before
        // the "+" dials that code on its own: "Room 205 911", "Code 911" are notes. List 79. Only before a "+" group
        // of 7 digits or more ("911 +12 +1 859-555-1234" is the + number), and a place's or code's word right
        // before it makes it a note too: "Door 911", "Code - 911", "Office #911" → the + number (list 79 O4)
        if (isShortCode(out) && runAt(chars, firstDigit) === out) {
          if (plusGroupDigits(chars, i) >= 7) {
            if (labelWordBefore(chars, firstDigit)) return [digitsFrom(chars, i, st), chars.length, false];
            if (phoneDigits(chars.slice(0, i).join("")) === out) return [out, chars.length, false];
          }
          i++; continue;
        }
        return [digitsFrom(chars, i, st), chars.length, false];
      }
      // a short code typed whole before a gap and a "+" group too short for a number: the code, when the text before
      // the "+" dials it on its own ("Door 911 +12 3456" dialed 911123456; bug hunt fl80 P5, list 81 O1)
      if (plusAfterGap(chars, i, out, hasLetters) && isShortCode(out) && runAt(chars, firstDigit) === out
        && phoneDigits(chars.slice(0, i).join("")) === out) return [out, chars.length, false];
      i++; continue;
    }
    // a price is no number: "$45 859 555 1234" dialed 458595551234, "859-555-1234 $45" 859555123445 (list 67, review fl66 ii-6)
    if (CURRENCY.includes(ch)) {
      const after = signAfterDigits(chars, i);
      if (hasDigit) {
        // a sign between two groups with a space before it ("Paid 45 $ 911", "45 $ 555 1234" dialed 45 and 1234):
        // either may be the price, so only a number typed whole after it; a short code typed whole before it
        // stays the first number ("911 $ 45"). List 75
        if (!after && signBetween(chars, i) && digitCount(out) < 7 && !out.startsWith("+") && !hasLetters
          && !(isShortCode(out) && runAt(chars, firstDigit) === out)) {
          return typedWholeAt(chars, i + 1, true) ? [digitsFrom(chars, i + 1, st), chars.length, false] : nothing;
        }
        // a sign after the digits ("45$", "45 €"): they are a price too (list 68, review fl67 iii-5)
        if (!after || digitCount(out) >= 7 || out.startsWith("+") || hasLetters) break;
        // only its own digits: "911 45$" is 911 and a price
        const [from, n] = priceStart(chars, i);
        if (n < out.length) return [out.slice(0, out.length - n), from, false];
        out = ""; hasDigit = false; groupStart = 0; opened = false; priced = noDigitBefore(chars, from); i++; continue;
      }
      // ... also when a label's rule read on from the gap before it ("Paid 45 $ 555 1234" dialed 1234; list 75)
      if (!after && signBetween(chars, i)) {
        return typedWholeAt(chars, i + 1, true) ? [digitsFrom(chars, i + 1, st), chars.length, false] : nothing;
      }
      let j = i + 1;
      // a space after the sign ("$ 45 859-555-1234" dialed 458595551234), unless it is the sign of the digits before it
      // ("45 $ 859-555-1234"; list 68, review fl67 iii-5)
      if (!after && !typedWholeAt(chars, i + 1)) {
        while (j < chars.length && isSpace(chars[j]) && !isLineBreak(chars[j])) j++;
      }
      while (isDigit(chars[j]) || ((chars[j] === "." || chars[j] === ",") && isDigit(chars[j + 1]))) j++;
      out = ""; groupStart = 0; opened = false; priced = noDigitBefore(chars, i) && isDigit(chars[j - 1]); i = j; continue;
    }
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
      // number: "24h vet 555-1234" dialed 244, "Apt 12B" (review fl60 #19). An "x" with no digit after it too: "3x" is
      // a dose, not a number and its extension ("2 tabs 3x 555-1234" dialed 2; list 67, review fl66 ii-6)
      if (isDigit(before) && !hasLetters && count <= 2 && !out.startsWith("+") && (!EXT_WORDS.includes(word) || (word === "x" && !isDigit(chars[j])))) {
        out = ""; hasDigit = false; groupStart = 0; opened = false; i = j; continue;
      }
      // a price's currency word ("Vet bill 120 USD, 859-555-1234" dialed 120): the digits are a price (list 68, review
      // fl67 iii-5)
      if (isSpace(before) && !hasLetters && count < 7 && !out.startsWith("+") && CURRENCY_WORDS.includes(word)) {
        // only its own digits: "911 45 USD" is 911 and a price
        const [from, n] = priceStart(chars, i);
        if (n < out.length) return [out.slice(0, out.length - n), from, false];
        out = ""; hasDigit = false; groupStart = 0; opened = false; i = j; continue;
      }
      // a street's number ("123 Oak Ave, 859-555-1234" dialed 123, "Lot 250 350 Farm Rd 859-..." nothing): a note; the
      // whole number after the street, else no link (list 68, review fl67 iii-6)
      if (isSpace(before) && !hasLetters && count < 7 && !out.startsWith("+")) {
        // An emergency code after a word that dials is the code, whatever follows ("Call 911 Animal Court" gave no
        // link; list 69, review fl68 L-3)
        const after = streetEnd(chars, i);
        if (after !== null && !codeAfterDialWord(chars, firstDigit, out)) {
          const rest = digitsFrom(chars, after, st);
          return digitCount(rest) >= 7 ? [rest, chars.length, false] : nothing;
        }
      }
      // an area code and an exchange typed in groups, then a word: four letters complete a vanity number, else no link
      // ("1 859 555 PETS" dialed 1859555, "859 555 Mom" 859555; list 67, review fl66 ii-7)
      if (!joined && !hasLetters && !EXT_WORDS.includes(word) && areaExchangeBefore(chars, i, out)) {
        // in capitals: "859 555 Home 1234" dialed 8595554663, "Suite 205 555 Main St" 2055556246 (list 67 O5, review
        // iii-3); else no link, as for "859 555 Mom"
        const end = vanityEnd(chars, i, 4);
        if (end === null || /[a-z]/.test(chars.slice(i, end).join(""))) return nothing;
        for (const c of chars.slice(i, end).join("").toLowerCase()) if (c >= "a" && c <= "z") { out += KEYPAD[c.charCodeAt(0) - 97]; lettersDialed++; }
        hasLetters = true;
        i = end;
        continue;
      }
      if (!joined && !hasLetters && count < 7 && !EXT_WORDS.includes(word)) {
        // letters after a space or bracket ("(800) PET-CARE"): a vanity number only after a
        // toll-free prefix, and only when 7 letters complete it, else nothing. After any other
        // digits the words are a note and the digits typed are the number: "911 if dying"
        // dialed 9114339464 and "911 emergency" nothing (review fl60 #1)
        if (!TOLL_FREE.includes(out.replace(/^\+/, ""))) break;
        // letters past the seventh, in the word that holds it, aren't dialed, as after a dash ("(888) GO-PETS-NOW"
        // had no link while "888-GO-PETS-NOW" dialed; list 69, review fl64 ii-5)
        const end = vanityEnd(chars, i, 7, true);
        if (end === null) return nothing;
        for (const c of chars.slice(i, end).join("").toLowerCase()) if (c >= "a" && c <= "z" && lettersDialed < 7) { out += KEYPAD[c.charCodeAt(0) - 97]; lettersDialed++; }
        hasLetters = true;
        i = end;
        continue;
      }
      // a leading 1 doesn't count: "1-888-GO-PETS-NOW" had no link while "888-GO-PETS-NOW" dialed (list 65, review fl64 ii-5)
      const numberDigits = count - (out.startsWith("1") || out.startsWith("+1") ? 1 : 0);
      if (!joined || EXT_WORDS.includes(word) || numberDigits >= (hasLetters ? 10 : 7) || !/^[a-z]+$/.test(word)) break;
      for (const c of word) out += KEYPAD[c.charCodeAt(0) - 97];
      lettersDialed += word.length;
      // a toll-free vanity number spelled in letters only: those past the seventh aren't dialed, as on a
      // keypad ("877-GO-KENNEL", "1-800-MATTRESS"; fl61 #18, list 64). With digits among the letters
      // ("1-800-PETS-4-YOU") a typing slip can't be ruled out: no link, as before
      const typed = out.replace(/^\+/, "");
      const p = TOLL_FREE.find((f) => typed.startsWith(f));
      if (p !== undefined && typed.length > p.length + 7 && typed.length - p.length === lettersDialed) {
        out = out.slice(0, out.length - (typed.length - p.length - 7));
        lettersDialed = 7;
      }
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
    if (ch === "/" && hasDigit && slashJoins(chars, i, out, true)) {
      // "859/555-1234" (review fl62 iii-6). After a word, "Rm 205/555-1234" (dialed 2055551234) can't be told from it:
      // no link (list 64; a phone word or a name after "Dr" dials since list 65, "Vet 859/555-1234"; any other word
      // since review fl65 i-1). Not an area code (N11, 0 or 1): two numbers ("911/555-1234"), but after a word or
      // digits no link, as after an area code ("Rm 911/555-1234" dialed 911, review fl65 i-2)
      if (!slashJoins(chars, i, out)) {
        if (wordOrDigitsBefore(chars, firstDigit)) return nothing;
        break;
      }
      if (otherWordBefore(chars, firstDigit, start)) return nothing;
      i++; continue;
    }
    if (ch === "." && hasDigit && !hasLetters) {
      const end = decimalEnd(chars, i);
      if (end !== null) {
        // a decimal ("Weight 9.11 kg", "Temp 99.9", "1) 0.00") is no number (they dialed 911, 999, 000): a label,
        // and a whole number after it is dialed, nothing shorter ("Weight 9.11 9 11"). After a number of 7 digits or
        // more it ends the number; after fewer they are a label with it (review fl65 i-3)
        let d = i - 1;
        while (d > firstDigit && isDigit(chars[d - 1])) d--;
        out = out.slice(0, out.length - (i - d));
        if (digitCount(out) >= 7) return [out, d, false];
        const rest = digitsFrom(chars, end, st);
        return digitCount(rest) >= 7 ? [rest, chars.length, false] : nothing;
      }
    }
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
      if (hasLetters && !vanityWhole(out)) return nothing;
      return [out, i, true];
    }
    if (ch === "(" && ((out.startsWith("+") && digitCount(out) >= 1 && digitCount(out) <= 3) || intlPrefixAndCode(out))
      && chars[i + 1] === "0" && chars[i + 2] === ")") {
      // "+44 (0)20 7946 0958": the trunk 0 is left out after a country code; also after "00" or "011" and one
      // ("0044 (0)20 7946 0958" dialed 004402079460958; bug hunt fl80 P6, list 81 O1)
      i += 3; continue;
    }
    if ((ch === ")" || ch === "]" || (ch === "." && isSpace(chars[i + 1]))) && !hasLetters && !opened && (out.length === 1 || out.length === 2)
      && !out.startsWith("+") && labelMarkAfterDigits(chars, i)) {
      // a list label: "2) 859-555-1234" and "2. 859-555-1234" dialed the 2 too (review fl61 #19).
      // One or two digits with a ")" or ". " right after them and no bracket opened
      // ("(1) 859-555-1234" is a country code; "1.859.555.1234" has no space), and only when a
      // whole number follows
      // Before a short number of 3 digits or more too: "1) 911" dialed 1911 (review fl62 iii-4)
      const rest = digitsFrom(chars, i + 1, st);
      // not 3 digits typed in groups of one and two ("1) 1 12", "1) 9-11" dialed 112 and 911; list 65)
      if (digitCount(rest) >= 3) return digitCount(rest) === 3 && mixedGroups(chars, i + 1) ? nothing : [rest, chars.length, false];
      // before one or two digits: no link ("1) 12" dialed 112, list 64, review fl63 iii-5). Also before digits that
      // give nothing, a range or a decimal ("1) 9-11", "1) 0.00"; review fl65 i-3/i-4)
      if (digitCount(rest) <= 2 && digitNext(chars, i + 1)) return nothing;
      // "1.)" is a list label too ("1.) 12" dialed 112). One with words after it and no number of 3 digits
      // or more dials nothing ("1) Apt. 4-12" dialed 1; list 65, review fl64 ii-7)
      // (only a label the text starts with: "Rm 9 1 1) days" read from the last 1 is no list)
      if (letterNext(chars, i + 1) && !chars.slice(0, firstDigit).some(isDigit)) return nothing;
      i++; continue;
    }
    if (ch === "(" && out === "" && isDigit(chars[i + 1]) && isDigit(chars[i + 2]) && chars[i + 3] === ")"
      && labelBefore(chars, i, start) && typedWholeAt(chars, i + 4)) {
      // two digits in brackets after a word, before a number typed whole: a note ("Sam (12) 555-1234" dialed 125551234;
      // list 68, review fl67 iii-6)
      const rest = digitsFrom(chars, i + 4, st);
      return digitCount(rest) >= 7 ? [rest, chars.length, false] : nothing;
    }
    if ((ch === "(" || ch === "[") && out === "" && i + 3 < chars.length && "123456789".includes(chars[i + 1])
      && isDigit(chars[i + 2]) && chars[i + 3] === (ch === "(" ? ")" : "]") && (typedWholeAt(chars, i + 4, true) || sevenRunAt(chars, i + 4))) {
      // a bracketed label of two digits, an age or a count, before a number typed as one: "Sam (12) 555 1234" dialed
      // 125551234 (list 70, review fl67 iii-6); also seven digits typed as one, "Sam (12) 5551234" (list 71, review fl70 #5)
      return [digitsFrom(chars, i + 4, st), chars.length, false];
    }
    if ((ch === "(" || ch === "[") && out === "" && i + 2 < chars.length && "123456789".includes(chars[i + 1])
      && chars[i + 2] === (ch === "(" ? ")" : "]")) {
      // a bracketed one-digit label: "(2) 859-555-1234" dialed 2859... (review fl62 iii-6).
      // Not "(1)", a country code; only before a number of 3 digits or more
      const rest = digitsFrom(chars, i + 3, st);
      // "(1)" too before 3 digits in groups of one and two: "(1) 9 11" dialed 1911 (review fl65 i-5)
      if (digitCount(rest) === 3 && mixedGroups(chars, i + 3)) return nothing;
      if (chars[i + 1] !== "1" && digitCount(rest) >= 3) return [rest, chars.length, false];
      // before one or two digits, "(1)" too: no link ("(1) 12" dialed 112, list 64)
      // also before digits that give nothing, a range or a decimal ("[9] 9-11", "[9] 1.12 kg"; review fl65 i-3/i-4)
      if (digitCount(rest) <= 2 && (digitNext(chars, i + 3) || (digitCount(rest) > 0 && dashThenDigit(chars, i + 3)))) return nothing;
      // "(1)" before a group of one or two digits is a label, not a country code: "(1) 12, 555-1234" dialed
      // 112 (list 65, review fl64 ii-7). The whole number after them, or nothing
      if (chars[i + 1] === "1" && digitNext(chars, i + 3)) {
        // with the memo shared: a fresh one made "(1) 1) " repeated take exponential time (list 67 O5, review iii-1).
        // What digitsFrom gives from a start doesn't depend on the read that asks
        const [first] = scan(chars, i + 3, { ranOff: false, memo: (st.memo ??= new Map()) });
        // a range there too ("(1) 9-11 555-1234" dialed 19115551234; review fl65 i-4)
        let g = i + 3;
        while (g < chars.length && isSpace(chars[g]) && !isLineBreak(chars[g])) g++;
        let e = g;
        while (isDigit(chars[e])) e++;
        let range = false;
        if ((e - g === 1 || e - g === 2) && dashThenDigit(chars, e, 2)) {
          // as the range rule below: no more digits after it, or only after a gap ("(1) 9-11 - 555-1234" isn't one)
          let d = e;
          while (d < chars.length && ((isSpace(chars[d]) && !isLineBreak(chars[d])) || DASHES.includes(chars[d]))) d++;
          let j = d;
          while (isDigit(chars[j])) j++;
          let k = j;
          while (k < chars.length && ((isSpace(chars[k]) && !isLineBreak(chars[k])) || DASHES.includes(chars[k]) || chars[k] === ".")) k++;
          range = !isDigit(chars[k]) || (j < k && chars.slice(j, k).every((c) => isSpace(c) && !isLineBreak(c)));
        }
        if (digitCount(first) === 1 || digitCount(first) === 2 || range) return digitCount(rest) >= 7 ? [rest, chars.length, false] : nothing;
      }
      opened = true;
      i++; continue;
    }
    const space = isSpace(ch);
    if (space || ch === "(" || ch === "[") {
      // a code or a room after a word, before a number typed whole: a note ("Gate code 1234 859-555-1234" dialed
      // 12348595551234, "Room 205 859-..."). Not when the two make one number ("Vet 859 555-1234"), nor a trunk or
      // international prefix ("0...") (list 68, review fl67 iii-6)
      if (space && !hasLetters && out.length >= 3 && out.length <= 6 && !out.startsWith("+") && !out.startsWith("0")
        && i - firstDigit === out.length && labelBefore(chars, firstDigit, start) && typedWholeAt(chars, i)
        && !typedWholeAt(chars, firstDigit)) {
        const rest = digitsFrom(chars, i, st);
        if (digitCount(rest) >= 7) return [rest, chars.length, false];
      }
      // a month and a year ("Jun 2026 555 1234", "Jun 12 2026 555 1234" dialed 20265551234, 1220265551234): a date, so
      // the whole number after it (a "+" one too, list 71 O4) or a short code typed whole, else no link (list 71, review fl70 #6). As the app's PhoneDial.swift
      if (space && !hasLetters && out.length === 4 && (out.startsWith("19") || out.startsWith("20")) && i - firstDigit === 4
        && monthYearBefore(chars, firstDigit) && (digitNext(chars, i) || plusNext(chars, i))) {
        const rest = digitsFrom(chars, i, st);
        if (digitCount(rest) >= 7) return [rest, chars.length, false];
        const code = shortCodeAt(chars, i);
        if (code !== null) return [code, chars.length, false];
        // (after a day too: the day's label rule then gives no link)
        if (noDigitBefore(chars, firstDigit) || !monthBefore(chars, firstDigit)) return nothing;
      }
      // a word after the code ("Room 205 call 555-1234" dialed 205): the code is a note, and the whole number after the
      // words is dialed, or a short code typed whole right after a dial word ("Room 205 call 911"); else as before. List 71,
      // review fl70 #6
      if (space && !hasLetters && out.length >= 3 && out.length <= 6 && !out.startsWith("+") && i - firstDigit === out.length
        && codeWordBefore(chars, firstDigit) && letterNext(chars, i)) {
        // (not when the next digits follow a code's word again: "Gate code 1234 Gate code 1234 911" dialed 1234911)
        let d = i;
        while (d < chars.length && !isDigit(chars[d])) d++;
        if (d === chars.length || !codeWordBefore(chars, d)) {
          const rest = digitsFrom(chars, i, st);
          if (digitCount(rest) >= 7) return [rest, chars.length, false];
        }
        const next = wordNext(chars, i);
        if (DIAL_WORDS.includes(next)) {
          let k = i;
          while (k < chars.length && !isLetter(chars[k])) k++;
          const code = shortCodeAt(chars, k + next.length);
          if (code !== null) return [code, chars.length, false];
        }
      }
      // after a code's or a room's word the digits are that, whatever follows: before a number typed whole, 7 digits
      // with a space too ("Code 1234 555-1234", "Room 205 555 1234" dialed 12345551234, 2055551234), and before a
      // shorter number no link ("Room 205 911" dialed 205911). List 70, review fl67 iii-6
      if (space && !hasLetters && out.length >= 3 && out.length <= 6 && !out.startsWith("+") && i - firstDigit === out.length
        && codeWordBefore(chars, firstDigit) && (digitNext(chars, i) || plusNext(chars, i))) {
        // a gate's or a cabin's phone: three digits, a space and four that end the number ("Front gate 555 1234", "Cabin
        // 555 1234" dialed 5551234 before list 70). Read as a code, the four left are no number. Not after a code's or a
        // room's word ("Room 205 1234", "Gate code 555 1234": a room or a code and another code). List 71, review fl70 #8
        if (out.length === 3 && codeWordBefore(chars, firstDigit, PLACE_WORDS) && typedWholeAt(chars, firstDigit, true)
          && !typedWholeAt(chars, firstDigit)) {
          return [out + chars.slice(i + 1, i + 5).join(""), chars.length, false];
        }
        // a "+" number after the code is that number ("Code 1234 +44 20 7946 0958", "Gate 4567 +1 555 123
        // 4567" dialed 12344420, 45671555); a short one no link (list 71, review fl70 #4)
        if (plusNext(chars, i)) {
          const rest = digitsFrom(chars, i, st);
          if (digitCount(rest) >= 7) return [rest, chars.length, false];
          if (noDigitBefore(chars, firstDigit)) return nothing;
        }
        // a number with its trunk 0 ("Room 2051 0800 123 456", "Room 205 07946 095812" dialed the room too): a code is
        // never part of one, so that number (list 71, review fl70 #6)
        if (zeroNext(chars, i) && !sevenRunAt(chars, i) && !typedWholeAt(chars, i, true)) {
          const rest = digitsFrom(chars, i, st);
          if (digitCount(rest) >= 7) return [rest, chars.length, false];
        }
        // seven digits typed as one, "5551234", are a number typed whole too ("Code 1234 5551234" dialed
        // 12345551234; list 71, review fl70 #3)
        const seven = sevenRunAt(chars, i);
        // three digits, then seven written "123 4567" (or "1234567"): a 3-3-4 number too ("Gate 555 123
        // 4567", "Lockbox 859 555 1234" dialed 1234567, 5551234) or a room and a number ("Room 205 555
        // 1234"); either read may dial a stranger, so no link (list 70 #15, review fl70 O2-1). As the app's PhoneDial.swift
        if (out.length === 3 && (seven || typedWholeAt(chars, i, true) && !typedWholeAt(chars, i))
            && noDigitBefore(chars, firstDigit)) return nothing;
        // (the seven alone: a short group after them is a note, as after "555-1234": "Code 1234 5551234 9 11")
        if (seven) return [digitsFrom(chars, i, st).slice(0, 7), chars.length, false];
        if (typedWholeAt(chars, i, true)) return [digitsFrom(chars, i, st), chars.length, false];
        const rest = digitsFrom(chars, i, st);
        // (only with no digit before it in the text: after a short label an empty read let the label be dialed ("12 Rm 911 20" dialed 12))
        if (digitCount(rest) < 7 && noDigitBefore(chars, firstDigit)) return nothing;
      }
      // one or two digits the text's digits start with, before ten typed whole, with no word before them: a label when
      // they can't be a country code, as after a word ("24 859-555-1234", "Mom: 24 …", "2 859-555-1234" dialed
      // 248595551234, 28595551234). 1 and 7 and the two-digit codes still join ("44 859-555-1234"). D34 a, list 81 O1
      if (space && !hasLetters && (out.length === 1 || out.length === 2) && !out.startsWith("+") && !out.startsWith("0")
        && i - firstDigit === out.length && noDigitBefore(chars, firstDigit) && typedWholeAt(chars, i)
        && (out.length === 2 ? !TWO_DIGIT_COUNTRY_CODES.has(out) : out !== "1" && out !== "7")) {
        const rest = digitsFrom(chars, i, st);
        if (rest.length === 10 && isWhole(rest)) return [rest, chars.length, false];
      }
      // A word and one or two digits before a gap are a label ("Line 2 911", "Apt 4 555-1234": they
      // dialed 2911 and 45551234) when a number of 3 digits or more follows; a 1 before ten digits
      // stays the country code ("Phone 1 859 555 1234", review fl62 iii-4)
      // (a dash and one or two digits next are a range, read below: "Unit 4 - 12 859-555-1234" dialed 128595551234)
      if (space && !hasLetters && (out.length === 1 || out.length === 2) && !out.startsWith("+") && i - firstDigit === out.length
        && !dashThenDigit(chars, i, 2) && labelBefore(chars, firstDigit, start)) {
        // after labels a "," or "&" joins, only a whole number or a short code typed whole: "Kids 2 ,3 555" and "Kids 2,3 1 555"
        // dialed 555 (list 67, review fl66 ii-4). As the digitsFrom rule for "Kids 2,3 555"
        const joined = joinedBefore(chars, firstDigit);
        // a second label of one digit ("Box 2 1 911" and "Vet 24 7 859-555-1234" dialed 1911 and
        // 2478595551234); a 1 before ten digits is the country code here too (list 64, review fl63 iii-3/iii-7)
        let g = i;
        while (g < chars.length && isSpace(chars[g]) && !isLineBreak(chars[g])) g++;
        if (!out.startsWith("0") && g + 1 < chars.length && isDigit(chars[g]) && chars[g] !== "0" && isSpace(chars[g + 1]) && !isLineBreak(chars[g + 1])) {
          const rest2 = digitsFrom(chars, g + 1, st);
          // not after a country code typed without "+" ("France 33 1 42 68 53 00"), unless a whole number follows
          if (digitCount(rest2) >= (joined ? 7 : 3) && !(chars[g] === "1" && digitCount(rest2) === 10 && !rest2.startsWith("+"))
            && !(out.length === 2 && digitCount(rest2) + 1 >= 8 && !isWhole(rest2))) return [rest2, chars.length, false];
          if ((digitCount(rest2) === 1 || digitCount(rest2) === 2) && digitNext(chars, g + 1)) return nothing;
        }
        // ... or of two digits after a one-digit label, before a whole number typed as one ("Open 9 11 555-1234" dialed
        // 115551234, "Box 2 12 859-555-1234" 128595551234; list 67, review fl66 ii-6)
        if (out.length === 1 && out !== "0" && isDigit(chars[g]) && chars[g] !== "0" && isDigit(chars[g + 1]) && isSpace(chars[g + 2])
          && !isLineBreak(chars[g + 2])) {
          const rest2 = digitsFrom(chars, g + 2, st);
          if ((isWhole(rest2) || digitCount(rest2) === 7) && typedWholeAt(chars, g + 2, true)) return [rest2, chars.length, false];
        }
        // Not a group starting with 0 ("UK 0 20 7946 0958", "Sydney 02 9876 5432": a trunk 0), nor two
        // digits before 8 digits or more ("UK 44 20 7946 0958" dialed 2079460958, a Maine number): a
        // country code typed without "+" (list 63 O5, review iii-1/2)
        const rest = digitsFrom(chars, i, st);
        if (joined && digitCount(rest) < 7) {
          const code = shortCodeAt(chars, i);
          if (code !== null) return [code, chars.length, false];
          if (digitCount(rest) > 0 || digitNext(chars, i)) return nothing;
        }
        // a lone 1 after a room's word is a label ("Rm 1 4-12 859-555-1234"), and two digits after a "," or "&"
        // ("Kids 22,33 859-555-1234" dialed 338595551234) before a whole number (list 66, review fl65 i-6)
        if (digitCount(rest) >= 3 && !(out === "1" && digitCount(rest) === 10 && !rest.startsWith("+") && !roomWordBefore(chars, firstDigit))
          && !out.startsWith("0")
          // (nor before a "+" number: "Dec 12 12345 +44 20 7946 0958" dialed 1212345; list 75)
          && !(out.length === 2 && digitCount(rest) >= 8 && !rest.startsWith("+") && !oneThenWhole(chars, i, rest)
               && !(isWhole(rest) && (joinedBefore(chars, firstDigit) || monthBefore(chars, firstDigit)
                                      || codeWordBefore(chars, firstDigit)
                                      || noCountryCode(out, chars, i, rest))))) return [rest, chars.length, false];
        // one or two digits after the label: too short for any number, and joined they made 112 or 911
        // ("Apt 1 12", "Rm 9 11"): no link (list 64, review fl63 iii-5)
        // Also digits that give nothing, a range or a decimal ("Rm 1 1-12", "Rm 4 9.11"; review fl65 i-3/i-4)
        if (!out.startsWith("0") && digitCount(rest) <= 2 && digitNext(chars, i)) return nothing;
      }
      if (space && digitCount(out) >= 7 && hoursFollow(chars, i + 1)) break;
      // a short group after a whole number ("859-555-1234 7 days", "(24/7)", "9 to 5") is a note; also after a
      // 7-digit one written with its dash, dot or brackets ("555-1234 9 11" dialed 5551234911; review fl66 ii-2)
      // ... and after seven digits typed as one ("5551234 9 11" dialed 5551234911; list 71)
      const sevenTyped = !hasLetters && i - firstDigit === 7 && out.length === 7 && !out.startsWith("+") && !out.startsWith("0") && !out.startsWith("1");
      if ((isWhole(out) || dashedSeven(chars, firstDigit, i) || sevenTyped) && shortGroupEnd(chars, i) !== null) {
        const end = shortGroupEnd(chars, i)!;
        if (end === chars.length) st.ranOff = true; // the group may go on past a cut
        break;
      }
      if (isWhole(out) || dashedSeven(chars, firstDigit, i)) {
        const end = shortGroupEnd(chars, i);
        if (end !== null) {
          if (end === chars.length) st.ranOff = true; // the group may go on past a cut
          break;
        }
        // three digits or more after a whole number aren't more of it either: an extension or a note
        // ("859-555-1234 205" dialed 8595551234205, list 64, review fl63 iii-7)
        let j = i;
        while (j < chars.length && ((isSpace(chars[j]) && !isLineBreak(chars[j])) || chars[j] === "(" || chars[j] === "[")) j++;
        let g = j;
        while (isDigit(chars[g])) g++;
        if (g - j >= 3) break;
      }
      // ... nor after seven typed as one ("5551234 205" dialed 5551234205; list 75). (No link would be safer, but an
      // empty read here lets a label before it be dialed: "12 then 5551234 205")
      if (sevenTyped) {
        let j = i;
        while (j < chars.length && ((isSpace(chars[j]) && !isLineBreak(chars[j])) || chars[j] === "(" || chars[j] === "[")) j++;
        let g = j;
        while (isDigit(chars[g])) g++;
        if (g - j >= 3) break;
      }
      // ... nor three after seven typed "555 1234" ("555 1234 205" dialed 5551234205). Only three that end the digits:
      // "138 1234 5678" is a number. D34 a, list 81 O1. As the app's PhoneDial
      if (spacedSeven(chars, out, hasLetters, firstDigit, i) && !codeWordBefore(chars, firstDigit) && lastGroupOfThree(chars, i)) {
        // Three, four, three starting 32-39 is also an Italian mobile ("333 1234 567" dialed 3331234): two readings, no
        // link. List 85 S2. As the app's PhoneDial
        if (chars[firstDigit] === "3" && chars[firstDigit + 1] !== "0" && chars[firstDigit + 1] !== "1") return nothing;
        break;
      }
      // after another country's number of 11 digits or more, a lone digit in a gap is a note ("+44 20 7946 0958 1 2"
      // dialed +44207946095812; list 67, review fl66 ii-3)
      // Not after a group of three ("+62 21 1234 567 8" dropped its last digit; list 68, review fl67 iii-8): the lone
      // digit ends a group of four typed apart, while the number stays within 15 digits
      let before = i;
      while (before > 0 && isDigit(chars[before - 1])) before--;
      if (intlDigits(out) >= 11 && (i - before !== 3 || intlDigits(out) >= 15)) {
        let j = i;
        while (j < chars.length && isSpace(chars[j]) && !isLineBreak(chars[j])) j++;
        const end = isDigit(chars[j]) && !isDigit(chars[j + 1]) ? shortGroupEnd(chars, i) : null;
        if (end !== null) {
          if (end === chars.length) st.ranOff = true;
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
      // "1 859 555 1234 205" isn't 1859555 and a second number (list 65, review fl64 ii-3)
      if (digitCount(out) >= 7 && rest >= 7 && !oneNumber && !oneAreaExchange(chars, i, out)) break;
      if (space) groupStart = out.length; else opened = true;
    }
    if (DASHES.includes(ch) && !hasLetters && (out.length === 1 || out.length === 2) && !out.startsWith("+") && firstDigit + out.length <= i
    && chars.slice(firstDigit + out.length, i).every((c) => isSpace(c) && !isLineBreak(c))
      && (labelBefore(chars, firstDigit, start) || rangeLabelBefore(chars, firstDigit))) {
      // a range after a word (or a list label, review fl65 i-4), "Rm 9-11" or "Ward 1-12" (they dialed 911 and 112): no link. Not when more
      // digits follow ("Dial 9-1-1"); list 64, review fl63 iii-5. Spaces around the dash too ("Rm 9 - 11", review fl64 ii-1)
      let d = i + 1;
      while (d < chars.length && isSpace(chars[d]) && !isLineBreak(chars[d])) d++;
      let j = d;
      while (isDigit(chars[j])) j++;
      let k = j;
      while (k < chars.length && ((isSpace(chars[k]) && !isLineBreak(chars[k])) || DASHES.includes(chars[k]) || chars[k] === ".")) k++;
      if ((j - d === 1 || j - d === 2) && !isDigit(chars[k])) {
        // a whole number after the range is dialed: "Unit 4-12, 859-555-1234" (list 65, review fl64 ii-2)
        const rest = digitsFrom(chars, j, st);
        if (digitCount(rest) >= 7) return [rest, chars.length, false];
        if (k === chars.length) st.ranOff = true;
        return nothing;
      }
      // ... also after a gap: "Unit 4-12 859-555-1234" dialed 4128595551234. Not after a dash or a dot
      // ("Dial 9-1-1"); a short number there is read as before
      if ((j - d === 1 || j - d === 2) && j < k && chars.slice(j, k).every((c) => isSpace(c) && !isLineBreak(c))) {
        const rest = digitsFrom(chars, j, st);
        if (digitCount(rest) >= 7) return [rest, chars.length, false];
      }
    }
    i++;
  }
  if (i >= chars.length) st.ranOff = true;
  if (!hasDigit) return nothing;
  // A note's own digits with no number of theirs after them (list 71, review fl70 #7): a code's or a room's number
  // after its word ("Room 205", "Gate 1234", "Room 205, call 555-1234" dialed 205, 1234, 205), a month's year ("Jun
  // 2026" dialed 2026) and a short number after a price ("Paid $9 11 555" dialed 11555). The whole number after it is
  // dialed, or a short code typed whole that no code's word labels ("Room 205, call 911"); else no link. Only with no
  // digit before it in the text (after a short label an empty read let the label be dialed). As the app's PhoneDial.swift
  if (!hasLetters && !out.startsWith("+") && digitCount(out) < 7) {
    let end = firstDigit + out.length;
    // (not a date's or a range's first part: "Gate code 12/25/2026 - 350" dialed 202635012 in a draft)
    const typedAsOne = chars.slice(firstDigit, end).every((c) => isDigit(c)) && !isDigit(chars[end])
      && !(("/." + DASHES).includes(chars[end] ?? "x") && isDigit(chars[end + 1]));
    const code = typedAsOne && noDigitBefore(chars, firstDigit) && codeWordBefore(chars, firstDigit);
    const isYear = (y: string): boolean => y.length === 4 && (y.startsWith("19") || y.startsWith("20"));
    const year = typedAsOne && isYear(out)
      && monthYearBefore(chars, firstDigit) && (noDigitBefore(chars, firstDigit) || !monthBefore(chars, firstDigit));
    // (a month's day and its year read as one, "Dec 12 2026, 123 4567" dialed 122026 once the year alone read empty)
    let y = firstDigit;
    while (isDigit(chars[y])) y++;
    let ys = y;
    while (ys < chars.length && isSpace(chars[ys]) && !isLineBreak(chars[ys])) ys++;
    const day = y - firstDigit;
    const dayYear = (day === 1 || day === 2) && ys > y && out.length === day + 4 && isYear(out.slice(day))
      && chars.slice(ys, ys + 4).join("") === out.slice(day) && !isDigit(chars[ys + 4])
      && monthBefore(chars, firstDigit) && noDigitBefore(chars, firstDigit);
    if (dayYear) end = ys + 4;
    if (code || year || dayYear) {
      // (not through another code's word: "Gate code 1234 Gate code 1234 911")
      let d = end;
      while (d < chars.length && !isDigit(chars[d])) d++;
      if (d < chars.length && codeWordBefore(chars, d)) return nothing;
      const rest = digitsFrom(chars, end, st);
      if (digitCount(rest) >= 7) return [rest, chars.length, false];
      // (a short code typed whole, not a floor's or a room's: "Room 205, 9 11", "Lot 12345 floor 911")
      if (isShortCode(rest) && shortCodeAt(chars, d) === rest && !roomWordBefore(chars, d)) return [rest, chars.length, false];
      return nothing;
    }
    // (a whole number after it is still dialed: "Paid $24/7, +44 20 7946 0958")
    // (a short code only typed whole: "Paid $9 9 11" dialed 911; list 74, review fl71 #7)
    if (priced && !(isShortCode(out) && shortCodeAt(chars, firstDigit) === out) && !(("/." + DASHES).includes(chars[i] ?? "x") && isDigit(chars[i + 1]))) {
      const rest = digitsFrom(chars, i, st);
      return digitCount(rest) >= 7 ? [rest, chars.length, false] : nothing;
    }
  }
  // a toll-free vanity number comes to ten digits (eleven with the 1): "800-PETS-4-U" is one
  // short, and which digit is missing can't be known (review fl60 #19)
  if (hasLetters) {
    const typed = out.replace(/^\+/, "");
    const prefix = TOLL_FREE.find((p) => typed.startsWith(p));
    if (prefix && typed.length !== prefix.length + 7) return nothing;
    if (!vanityWhole(out)) return nothing;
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
