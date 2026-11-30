// Check-offs tapped on the sitter link page with no signal (Fresh list 15 O1,
// review #12): they were dropped with "Couldn't reach PetBindr". Now they wait in
// this browser's storage, the row says "Not sent yet", and they go out when the
// phone is back online, or the next time the page loads. Resending is safe: the
// server uses one log ID per meal/dose and day, so a check-off that did arrive
// (its answer lost on the way back) comes back "already" the second time.
// Tested by scripts/link-queue-test.mts.

export type PendingCheckOff = {
  petId: string;
  kind: "feeding" | "medication";
  itemId: string;
  due: number; // the row's due time (ms), which also says which day
  amount?: "all" | "some" | "none";
  glucose?: number;
  at: number; // when it was tapped (ms)
};

/** The part of window.localStorage used here (a Map stands in for it in the test) */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const storageKey = (link: string) => `petbindr-link-pending:${link}`;
// A queued check-off older than this is dropped unsent: the server only takes
// today's and yesterday's anyway
const MAX_AGE_MS = 36 * 3600 * 1000;

export const pendingKey = (p: Pick<PendingCheckOff, "petId" | "kind" | "itemId" | "due">) =>
  `${p.kind}|${p.petId}|${p.itemId}|${p.due}`;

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

function write(store: KeyValueStore | null, link: string, list: PendingCheckOff[]) {
  if (!store) return;
  try {
    if (list.length) store.setItem(storageKey(link), JSON.stringify(list));
    else store.removeItem(storageKey(link));
  } catch {
    // Private mode or storage full: the row still shows "Not sent yet" until the page closes
  }
}

/** Queues a check-off; a second tap on the same row (a different amount) replaces it */
export function addPending(store: KeyValueStore | null, link: string, entry: PendingCheckOff): PendingCheckOff[] {
  const list = readPending(store, link, entry.at).filter((p) => pendingKey(p) !== pendingKey(entry));
  list.push(entry);
  write(store, link, list);
  return list;
}

/** Takes one back off the queue (Undo on a row that never left the phone) */
export function removePending(store: KeyValueStore | null, link: string, key: string): PendingCheckOff[] {
  const list = readPending(store, link).filter((p) => pendingKey(p) !== key);
  write(store, link, list);
  return list;
}

export type FlushResult = {
  sent: number;
  // The server said no (link ended, meal no longer on the schedule, too late):
  // taken off the queue, and told to the sitter
  refused: { entry: PendingCheckOff; message: string }[];
  left: PendingCheckOff[]; // still no signal: kept for next time
};

/**
 * Sends the queue in the order tapped. `send` throws `offline` (an Error whose
 * message is `offlineMessage`) when there's no signal: that one and the rest stay.
 */
export async function flushPending(
  store: KeyValueStore | null, link: string,
  send: (entry: PendingCheckOff) => Promise<unknown>, offlineMessage: string, now = Date.now(),
): Promise<FlushResult> {
  const list = readPending(store, link, now).sort((a, b) => a.at - b.at);
  const result: FlushResult = { sent: 0, refused: [], left: [] };
  for (let i = 0; i < list.length; i++) {
    try {
      await send(list[i]);
      result.sent++;
    } catch (e) {
      const message = (e as Error).message;
      if (message === offlineMessage) break;
      result.refused.push({ entry: list[i], message });
    }
    // Off the queue after each one, so a page closed halfway doesn't send it
    // twice (harmless, but a wasted call). Re-read: a tap made meanwhile stays.
    removePending(store, link, pendingKey(list[i]));
  }
  result.left = readPending(store, link, now);
  return result;
}
