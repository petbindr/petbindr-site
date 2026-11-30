// Checks for app/s/loadQueue.ts (sitter link page loads). Run: node scripts/link-load-test.mts
import { loadQueue, shouldAutoRefresh } from "../app/s/loadQueue.ts";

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

console.log(`\n${ok} passed, ${bad} wrong`);
process.exit(bad ? 1 : 0);
