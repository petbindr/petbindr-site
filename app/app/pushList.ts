// Pure helpers for webPush.ts (list 75 #13), apart so scripts/service-worker-test.mts can run them.

export type Entry = { endpoint: string; p256dh: string; auth: string; addedAt?: unknown };
const MAX = 5;

/** The account's list with `add` (replacing the same browser) and without `remove`, newest 5. */
export function nextList(list: unknown, add: Entry | null, remove: string[]): Entry[] {
  const now = (Array.isArray(list) ? list : []).filter((e): e is Entry => !!e && typeof e === "object" && typeof (e as Entry).endpoint === "string");
  const gone = new Set([...remove, ...(add ? [add.endpoint] : [])]);
  return [...now.filter((e) => !gone.has(e.endpoint)), ...(add ? [add] : [])].slice(-MAX);
}

export function isAppleMobile(ua: string, platform: string, touchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (platform === "MacIntel" && touchPoints > 1);
}
