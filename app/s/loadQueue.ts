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
