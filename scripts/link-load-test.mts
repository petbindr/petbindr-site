// Checks for app/s/loadQueue.ts (sitter link page loads). Run: node scripts/link-load-test.mts
import { lateRecheckDelay, loadQueue, pausingRefresh, shouldAutoRefresh } from "../app/s/loadQueue.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

const calls: boolean[] = [];
let release: () => void = () => {};
const load = loadQueue((isOpen) => { calls.push(isOpen); return new Promise<void>((r) => { release = r; }); });

// Opening the page: an open
const first = load();
check("first load is an open", calls.length === 1 && calls[0] === true);
// While it runs: two refreshes (a check-off saved, the timer) make one more load
load(true); load(true);
check("one load at a time", calls.length === 1);
release(); await new Promise((r) => setTimeout(r, 0));
check("the waiting refreshes run once, as a refresh", calls.length === 2 && calls[1] === false);
release(); await first;
check("nothing more queued", calls.length === 2);

// A refresh, then coming back to the page while it runs: the queued one is an open
const second = load(true);
check("timer refresh isn't an open", calls[2] === false);
load(false);
release(); await new Promise((r) => setTimeout(r, 0));
check("coming back while a refresh runs still counts as an open", calls[3] === true);
release(); await second;

check("no refresh while hidden", !shouldAutoRefresh("hidden"));
check("refresh while on screen", shouldAutoRefresh("visible"));

// List 82 #6: the 5-minute refresh pauses while hidden; back on screen it loads only if the data is old
{
  let now = 0, next = 0;
  const waiting = new Map<number, { at: number; every: number | null; fn: () => void }>();
  const add = (fn: () => void, ms: number, every: number | null) => { waiting.set(++next, { at: now + ms, every, fn }); return next; };
  const clear = (id: number) => { waiting.delete(id); };
  const timers = { setTimeout: (f: () => void, ms: number) => add(f, ms, null), setInterval: (f: () => void, ms: number) => add(f, ms, ms), clearTimeout: clear, clearInterval: clear } as never;
  const pass = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...waiting].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, t] = due;
      now = t.at;
      if (t.every === null) waiting.delete(id); else t.at += t.every;
      t.fn();
    }
    now = end;
  };
  const min = 60_000;
  let last: number | null = null;
  const made: string[] = [];
  const auto = pausingRefresh(5 * min, { lastLoaded: () => last, now: () => now, timers,
    open: () => { made.push(`open ${now / min}`); last = now; }, refresh: () => { made.push(`refresh ${now / min}`); last = now; } });
  const took = () => made.splice(0).join(", ");
  last = 0; auto.start();
  pass(11 * min);
  check("on screen: every 5 minutes", took() === "refresh 5, refresh 10");
  auto.hidden(); pass(60 * min);
  check("hidden an hour: nothing", took() === "");
  auto.visible();
  check("back after an hour: one load at once, an open", took() === "open 71");
  pass(5 * min);
  check("... then every 5 minutes again", took() === "refresh 76");
  pass(min); auto.hidden(); pass(min); auto.visible();
  check("back with data 2 minutes old: no load", took() === "");
  pass(3 * min);
  check("... it loads when the data is 5 minutes old", took() === "refresh 81");
  auto.hidden(); pass(min); auto.missed(); auto.visible();
  check("a late recheck due while hidden: loads on the way back", took() === "open 82");
  auto.hidden(); auto.visible();
  check("... only once", took() === "");
  last = null; auto.hidden(); auto.visible();
  check("never loaded (the first load failed): coming back tries", took() === "open 82");
  auto.stop(); pass(60 * min);
  check("stopped: nothing", took() === "");
}

// Review fl67 i-3: a phone an hour fast stamped 8 AM as put on at 9:45 while the server's clock said 8:45.
// The server skips the stamp and says it counts in 58 minutes; the page loads again then (a second after),
// whatever its own clock says: the wait is from the server's answer, never worked out from Date.now()
{
  const realNow = Date.now;
  try {
    Date.now = () => realNow() - 3 * 3600_000; // this phone's clock three hours slow
    check("fl67 i-3 the page loads again when a skipped stamp counts, by the server's count (58 min + 1 s)",
      lateRecheckDelay([{ lateRecheckInMs: 58 * 60_000 }]) === 58 * 60_000 + 1000);
  } finally { Date.now = realNow; }
  check("fl67 i-3 ... the soonest pet's", lateRecheckDelay([{ lateRecheckInMs: 30 * 60_000 }, {}, { lateRecheckInMs: 20 * 60_000 }]) === 20 * 60_000 + 1000);
  check("fl67 i-3 ... none sent (older servers, no stamp ahead): no extra load",
    lateRecheckDelay([{}, { lateRecheckInMs: undefined }]) === null && lateRecheckDelay(undefined) === null && lateRecheckDelay([]) === null);
  check("fl67 i-3 ... a value that isn't a sane wait is ignored (0, negative, past a day, text)",
    lateRecheckDelay([{ lateRecheckInMs: 0 }, { lateRecheckInMs: -5 }, { lateRecheckInMs: 2 * 86400_000 }, { lateRecheckInMs: "60000" }]) === null);
}

console.log(`\n${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
