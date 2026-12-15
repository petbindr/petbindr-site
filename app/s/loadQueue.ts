// One load at a time for the sitter link page (SitterLinkView). A load asked for
// meanwhile (a check-off just saved) runs right after, so a reply read before the
// save can't put "Done" back to not done. `refresh` marks the page updating itself
// (timer, after a check-off, Try again): the owner doesn't see those as opens
// (Fresh list 14, review #9). Asked for meanwhile, an open wins over a refresh.
// Tested by scripts/link-load-test.mts.
export function loadQueue(run: (isOpen: boolean) => Promise<void>) {
  let loading = false, again = false, pendingOpen = false;
  return async (refresh = false) => {
    if (!refresh) pendingOpen = true;
    if (loading) { again = true; return; }
    loading = true;
    try {
      do {
        again = false;
        const isOpen = pendingOpen;
        pendingOpen = false;
        await run(isOpen);
      } while (again);
    } finally {
      loading = false;
    }
  };
}

/** The 5-minute refresh: only while the page is on screen */
export function shouldAutoRefresh(visibilityState: string) {
  return visibilityState === "visible";
}

/** The 5-minute refresh, paused while the page is hidden. Back on screen, it loads once if the last
 *  good load is `every` old or more (or a late recheck came due meanwhile); younger, it waits out the
 *  rest. So a glance away and back doesn't read the whole link again (list 82 #6). */
export function pausingRefresh(every: number, deps: {
  lastLoaded: () => number | null;
  /** Coming back to the page: the owner sees it as an open */
  open: () => void;
  /** The page updating itself */
  refresh: () => void;
  now?: () => number;
  timers?: Pick<typeof globalThis, "setTimeout" | "clearTimeout" | "setInterval" | "clearInterval">;
}) {
  const now = deps.now || (() => Date.now());
  const timers = deps.timers || globalThis;
  let once: ReturnType<typeof setTimeout> | undefined;
  let repeat: ReturnType<typeof setInterval> | undefined;
  let missed = false;
  const stop = () => { timers.clearTimeout(once); timers.clearInterval(repeat); };
  const run = () => { stop(); repeat = timers.setInterval(deps.refresh, every); };
  return {
    start: run,
    stop,
    hidden: stop,
    /** A load wanted while the page was hidden: made on the way back, whatever its age */
    missed: () => { missed = true; },
    visible() {
      stop();
      const last = deps.lastLoaded();
      const left = last === null ? 0 : every - (now() - last);
      if (missed || left <= 0) {
        missed = false;
        run();
        deps.open();
      } else once = timers.setTimeout(() => { run(); deps.refresh(); }, left);
    },
  };
}

/** When to load again because a dose stamp the server skipped as ahead of its clock (a phone whose clock
 *  runs fast stamped it) starts to count and may change a late moment (review fl67 i-3: the page kept the
 *  answer worked out without it until its 5-minute refresh). Each pet's `lateRecheckInMs` is counted by
 *  the server from its own clock when it answered, so the phone's clock doesn't matter. The soonest, a
 *  second after; null: none, or nothing within a day (older servers send none). */
export function lateRecheckDelay(pets: { lateRecheckInMs?: unknown }[] | null | undefined): number | null {
  let soonest: number | null = null;
  for (const p of pets || []) {
    const ms = p?.lateRecheckInMs;
    if (typeof ms === "number" && Number.isFinite(ms) && ms > 0 && ms <= 24 * 3600_000 && (soonest === null || ms < soonest)) soonest = ms;
  }
  return soonest === null ? null : soonest + 1000;
}
