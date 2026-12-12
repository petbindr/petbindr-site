// Check-offs tapped on the sitter link page with no signal (Fresh list 15 O1,
// review #12): they were dropped with "Couldn't reach PetBindr". Now they wait in
// this browser's storage, the row says "Not sent yet", and they go out when the
// phone is back online, or the next time the page loads. Resending is safe: the
// server uses one log ID per meal/dose and day, so a check-off that did arrive
// (its answer lost on the way back) comes back "already" the second time.
// Fresh list 17 L1 (review #6): kept 3 days (the server takes ones made before
// the link ended for that long, if they were inside the sit), a passing server
// error keeps them like no signal, "already" from someone else is reported
// (with a glucose reading that couldn't be saved), Undo on a queued row is
// queued too (it may have arrived), and a tap made while sending is kept.
// Tested by scripts/link-queue-test.mts.

export type PendingCheckOff = {
  petId: string;
  kind: "feeding" | "medication";
  itemId: string;
  due: number; // the row's due time (ms), which also says which day
  amount?: "all" | "some" | "none";
  glucose?: number;
  at: number; // when it was tapped (ms, this phone's clock; sent as "how long ago")
  label?: string; // "Rex: Dinner (6:00 PM)", for the page after the link ended
  // Undo on a queued row: it may have reached the server (a timed-out answer),
  // so the server is asked to undo it if it's there
  undo?: boolean;
  // The pet's zone the row's time was shown in (review 2026-12-03 #6): the
  // server matches `due` in it, so a tap queued over a home-zone move ticks
  // the dose it was for. Older entries: none.
  zone?: string;
  // The tap's random ID (review 2026-12-01-fl19 #2), sent with the direct call
  // and kept here when it is queued. A queued Undo sends it too, so the server
  // undoes that tap's check-off even if it arrived after the Undo was tapped.
  tapId?: string;
};

/** A random ID for one tap (8-64 of A-Z a-z 0-9 _ -, as the server checks) */
export function newTapId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch { /* older browsers */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** The part of window.localStorage used here (a Map stands in for it in the test) */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const storageKey = (link: string) => `petbindr-link-pending:${link}`;
// A queued check-off older than this is dropped unsent: the server takes them
// for 3 days (links.js LATE_CHECKOFF_MS)
export const MAX_AGE_MS = 3 * 86400 * 1000;

export const pendingKey = (p: Pick<PendingCheckOff, "petId" | "kind" | "itemId" | "due">) =>
  `${p.kind}|${p.petId}|${p.itemId}|${p.due}`;

/** One exact queued entry (the same row tapped again is a different one) */
const entryId = (p: PendingCheckOff) => `${pendingKey(p)}|${p.at}|${p.undo ? "undo" : p.amount || ""}|${p.glucose ?? ""}`;

export function readPending(store: KeyValueStore | null, link: string, now = Date.now()): PendingCheckOff[] {
  if (!store) return [];
  try {
    const raw = JSON.parse(store.getItem(storageKey(link)) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((p): p is PendingCheckOff =>
      p && typeof p.petId === "string" && (p.kind === "feeding" || p.kind === "medication") &&
      typeof p.itemId === "string" && Number.isFinite(p.due) && Number.isFinite(p.at) && now - p.at < MAX_AGE_MS);
  } catch {
    return [];
  }
}

/** The check-offs a row shows as "Not sent yet" (a queued Undo shows nothing) */
export const queuedCheckOffs = (list: PendingCheckOff[]) => list.filter((p) => !p.undo);

function write(store: KeyValueStore | null, link: string, list: PendingCheckOff[]) {
  if (!store) return;
  try {
    if (list.length) store.setItem(storageKey(link), JSON.stringify(list));
    else store.removeItem(storageKey(link));
  } catch {
    // Private mode or storage full: the row still shows "Not sent yet" until the page closes
  }
}

/** Queues a check-off (or an Undo); a second tap on the same row replaces it */
export function addPending(store: KeyValueStore | null, link: string, entry: PendingCheckOff): PendingCheckOff[] {
  const list = readPending(store, link, entry.at).filter((p) => pendingKey(p) !== pendingKey(entry));
  list.push(entry);
  write(store, link, list);
  return list;
}

/** Takes one back off the queue */
export function removePending(store: KeyValueStore | null, link: string, key: string): PendingCheckOff[] {
  const list = readPending(store, link).filter((p) => pendingKey(p) !== key);
  write(store, link, list);
  return list;
}

/**
 * A direct check-off or Undo of a row settles it: whatever is still queued for
 * that row (a queued Undo, or a check-off another tab queued) is dropped, so
 * the next flush doesn't undo the new check-off or redo the undone one
 * (review 2026-12-02 #6: a queued Undo deleted the check-off made after it).
 */
export function settleRow(store: KeyValueStore | null, link: string,
  row: Pick<PendingCheckOff, "petId" | "kind" | "itemId" | "due">): PendingCheckOff[] {
  return removePending(store, link, pendingKey(row));
}

/** The part of navigator.locks (Web Locks) used here */
export type LocksLike = {
  request: (name: string, options: { ifAvailable: boolean }, callback: (lock: unknown) => Promise<void>) => Promise<unknown>;
};
// The storage lock (browsers without Web Locks) lasts at most this long, so a
// tab closed while sending doesn't stop the others for good
export const STORAGE_LOCK_MS = 60_000;
export const flushLockKey = (link: string) => `petbindr-link-flushing:${link}`;

/**
 * Runs `fn` (sending the queue) in one tab at a time (review 2026-12-02 #6: two
 * tabs of the link could send the same entries at once). Web Locks where the
 * browser has them, else a short-lived lock in localStorage. False if another
 * tab is sending: its storage events update this tab's rows.
 */
export async function withFlushLock(locks: LocksLike | null | undefined, store: KeyValueStore | null,
  link: string, fn: () => Promise<void>, now = () => Date.now()): Promise<boolean> {
  if (locks) {
    let ran = false;
    await locks.request(`petbindr-link-flush:${link}`, { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      ran = true;
      await fn();
    });
    return ran;
  }
  const key = flushLockKey(link);
  const mine = `${now()}:${Math.random()}`;
  try {
    const held = store?.getItem(key);
    if (held && now() < Number(held.split(":")[0]) + STORAGE_LOCK_MS) return false;
    store?.setItem(key, mine);
    // Another tab that wrote at the same moment: the last write wins
    if (store && store.getItem(key) !== mine) return false;
  } catch {
    // No storage: just this tab
  }
  try {
    await fn();
  } finally {
    try { if (store?.getItem(key) === mine) store.removeItem(key); } catch { /* */ }
  }
  return true;
}

/** Takes this exact entry off: one that replaced it meanwhile (tapped again) stays */
function removeExact(store: KeyValueStore | null, link: string, entry: PendingCheckOff) {
  const list = readPending(store, link).filter((p) => entryId(p) !== entryId(entry));
  write(store, link, list);
}

/** Undo on a "Not sent yet" row: it may have reached the server already */
export function undoPending(store: KeyValueStore | null, link: string, entry: PendingCheckOff, now = Date.now()): PendingCheckOff[] {
  const { amount: _a, glucose: _g, ...rest } = entry;
  return addPending(store, link, { ...rest, undo: true, at: now });
}

/** What the server answered for one check-off */
export type SendAnswer = { already?: boolean; mine?: boolean; undone?: boolean; done?: { by?: string; glucose?: number } | null };

export type FlushResult = {
  sent: number;
  // What each row shows now, by pendingKey: the server's answer (null: undone)
  shows: Map<string, SendAnswer["done"]>;
  saved: PendingCheckOff[]; // check-offs saved now (not Undos, not "already", not undone later in the same send)
  undone: PendingCheckOff[]; // Undos sent: rows that are no longer saved (review 2026-12-02 #15)
  // The server said no (link ended, meal no longer on the schedule, too late):
  // taken off the queue, and told to the sitter
  refused: { entry: PendingCheckOff; message: string }[];
  // Someone else had already checked it off: theirs stands. glucoseLost: the
  // reading typed with it wasn't saved
  already: { entry: PendingCheckOff; by: string; glucoseLost: boolean }[];
  left: PendingCheckOff[]; // still no signal, or a passing server error: kept for next time
};

/**
 * Sends the queue in the order tapped, including taps made while it sends.
 * `keep(error)` is true for no signal and passing server errors: that one and
 * the rest stay for next time.
 */
export async function flushPending(
  store: KeyValueStore | null, link: string,
  send: (entry: PendingCheckOff) => Promise<unknown>, keep: (error: unknown) => boolean, now = Date.now(),
): Promise<FlushResult> {
  const result: FlushResult = { sent: 0, shows: new Map(), saved: [], undone: [], refused: [], already: [], left: [] };
  const tried = new Set<string>();
  for (;;) {
    // Re-read each time: a tap made meanwhile is sent too, and one that
    // replaced an entry being sent isn't lost
    const next = readPending(store, link, now).sort((a, b) => a.at - b.at).find((p) => !tried.has(entryId(p)));
    if (!next) break;
    tried.add(entryId(next));
    try {
      const answer = ((await send(next)) || {}) as SendAnswer;
      result.sent++;
      if (next.undo ? answer.undone : answer.done) result.shows.set(pendingKey(next), next.undo ? null : answer.done);
      if (next.undo) {
        // A queued Undo took it back: not "saved for" the owner any more
        result.saved = result.saved.filter((p) => pendingKey(p) !== pendingKey(next));
        result.undone.push(next);
      } else if (answer.already && answer.mine === false) {
        result.already.push({ entry: next, by: answer.done?.by || "Someone", glucoseLost: typeof next.glucose === "number" });
      } else {
        // Saved now, or "already, mine": an earlier send of it got there but
        // its answer never came back, so it was never shown as saved (review
        // 2026-12-03 #7). recordOutcome lists a row once.
        result.saved.push(next);
      }
    } catch (e) {
      if (keep(e)) break;
      result.refused.push({ entry: next, message: (e as Error).message });
    }
    // Off the queue after each one, so a page closed halfway doesn't send it twice
    removeExact(store, link, next);
  }
  result.left = readPending(store, link, now);
  return result;
}

/**
 * The page's pets with the rows just sent as the server answered. Without it a row
 * went back to a plain "Done" button until the next refresh, and for the rest of the
 * day when the page was opened too often to refresh: a dose given once looked not
 * given (Fresh list 73 #3). Rows that weren't sent are the same objects.
 */
export function withSent<I extends { kind: string; id: string; due: string; done: unknown }, P extends { id: string; today: I[] }>(
  pets: P[], shows: FlushResult["shows"],
): P[] {
  return pets.map((pet) => ({ ...pet, today: pet.today.map((item) => {
    const key = pendingKey({ petId: pet.id, kind: item.kind as PendingCheckOff["kind"], itemId: item.id, due: Date.parse(item.due) });
    return shows.has(key) ? { ...item, done: shows.get(key) ?? null } : item;
  }) }));
}

/** Lines telling the sitter what happened to check-offs sent late */
export function flushNotes(result: Pick<FlushResult, "refused" | "already">, owner: string): string[] {
  const lines: string[] = [];
  const name = (p: PendingCheckOff) => p.label || (p.kind === "medication" ? "A dose" : "A meal");
  for (const { entry, message } of result.refused) {
    lines.push(`${entry.undo ? `Undo of ${name(entry)}` : name(entry)} made without a signal couldn't be saved: ${message}${entry.undo ? "" : ` Let ${owner} know.`}`);
  }
  for (const { entry, by, glucoseLost } of result.already) {
    lines.push(`${name(entry)} was already checked off by ${by}, so yours wasn't added.` +
      // Told directly: Send Update is gone once the link has ended (hand-check 19 finding 6)
      (glucoseLost ? ` The glucose reading you typed wasn't saved: tell ${owner} directly (a text or a call).` : ""));
  }
  return lines;
}

// ---------------------------------------------------------------------------
// What happened to check-offs sent late, kept in this browser's storage per
// link (review 2026-12-03 #7): "Saved for", refusal and "already" notes were
// kept in the tab that sent them, so a second tab's rows left "Not sent yet"
// with nothing said. Every tab reads this and follows its storage events.
// ---------------------------------------------------------------------------

export const outcomeKey = (link: string) => `petbindr-link-outcome:${link}`;
export type Outcome = { saved: PendingCheckOff[]; notes: { text: string; at: number }[] };

export function readOutcome(store: KeyValueStore | null, link: string, now = Date.now()): Outcome {
  const empty: Outcome = { saved: [], notes: [] };
  if (!store) return empty;
  try {
    const raw = JSON.parse(store.getItem(outcomeKey(link)) || "null");
    if (!raw || typeof raw !== "object") return empty;
    const saved = Array.isArray(raw.saved) ? raw.saved.filter((p: PendingCheckOff) =>
      p && typeof p.petId === "string" && typeof p.itemId === "string" && Number.isFinite(p.due) &&
      Number.isFinite(p.at) && now - p.at < MAX_AGE_MS) : [];
    const notes = Array.isArray(raw.notes) ? raw.notes.filter((n: { text: string; at: number }) =>
      n && typeof n.text === "string" && Number.isFinite(n.at) && now - n.at < MAX_AGE_MS) : [];
    return { saved, notes };
  } catch {
    return empty;
  }
}

function writeOutcome(store: KeyValueStore | null, link: string, o: Outcome) {
  if (!store) return;
  try {
    if (o.saved.length || o.notes.length) store.setItem(outcomeKey(link), JSON.stringify(o));
    else store.removeItem(outcomeKey(link));
  } catch {
    // Private mode or storage full: this tab still shows it (the caller keeps the result)
  }
}

/**
 * Records a send's outcome: rows no longer saved (`unsaved`: pendingKeys of
 * Undos, queued or direct) come off "Saved for" first, then `saved` rows go
 * on (once per row), then the notes. Returns what every tab should show.
 */
export function recordOutcome(store: KeyValueStore | null, link: string,
  change: { saved?: PendingCheckOff[]; unsaved?: string[]; notes?: string[] }, now = Date.now()): Outcome {
  const o = readOutcome(store, link, now);
  const gone = new Set(change.unsaved || []);
  const added = change.saved || [];
  const addedKeys = new Set(added.map(pendingKey));
  const saved = [...o.saved.filter((p) => !gone.has(pendingKey(p)) && !addedKeys.has(pendingKey(p))), ...added];
  const notes = [...o.notes, ...(change.notes || []).map((text) => ({ text, at: now }))];
  const next = { saved, notes };
  writeOutcome(store, link, next);
  return next;
}

/** The sitter read the notes (OK) */
export function clearOutcomeNotes(store: KeyValueStore | null, link: string, now = Date.now()): Outcome {
  const next = { ...readOutcome(store, link, now), notes: [] };
  writeOutcome(store, link, next);
  return next;
}
