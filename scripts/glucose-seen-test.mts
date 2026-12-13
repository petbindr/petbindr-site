// Checks for app/app/glucoseSeen.ts (which medications offer a glucose reading on /app
// Today, list 75 #7). Run: node scripts/glucose-seen-test.mts
import { medsWithReadings, GLUCOSE_SEEN_KEY } from "../app/app/glucoseSeen.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const store = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const now = new Date("2026-12-12T18:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86400000);

{
  const s = store();
  const got = medsWithReadings(["ins", "apo"], [{ scheduleId: "ins", glucose: 320, actualTime: daysAgo(1) }, { scheduleId: "apo", actualTime: daysAgo(1) }], now, s);
  check("a reading in the loaded logs: offered", got.has("ins"));
  check("no reading: not offered (one-tap Done stays)", !got.has("apo"));
  check("remembered in the browser", JSON.parse(s.m.get(GLUCOSE_SEEN_KEY)!).ins === daysAgo(1).getTime());
  check("remembered next time with no reading in the two days loaded", medsWithReadings(["ins"], [], now, s).has("ins"));
  check("still offered at 89 days", medsWithReadings(["ins"], [], new Date(daysAgo(1).getTime() + 89 * 86400000), s).has("ins"));
  check("not after 90 days (the app's window)", !medsWithReadings(["ins"], [], new Date(daysAgo(1).getTime() + 90 * 86400000), s).has("ins"));
  check("and forgotten then", !JSON.parse(s.m.get(GLUCOSE_SEEN_KEY)!).ins);
}
{
  const s = store();
  medsWithReadings(["ins"], [{ scheduleId: "ins", glucose: 100, actualTime: daysAgo(2) }], now, s);
  medsWithReadings(["ins"], [{ scheduleId: "ins", glucose: 100, actualTime: daysAgo(5) }], now, s);
  check("keeps the newest reading's time", JSON.parse(s.m.get(GLUCOSE_SEEN_KEY)!).ins === daysAgo(2).getTime());
  check("only the medications asked about", medsWithReadings(["other"], [], now, s).size === 0);
  check("a Firestore timestamp is read", medsWithReadings(["t"], [{ scheduleId: "t", glucose: 90, actualTime: { toDate: () => daysAgo(3) } }], now, s).has("t"));
  check("a null reading isn't one", !medsWithReadings(["n"], [{ scheduleId: "n", glucose: null, actualTime: daysAgo(1) }], now, s).has("n"));
  check("a log far in the future is ignored", !medsWithReadings(["f"], [{ scheduleId: "f", glucose: 90, actualTime: new Date(now.getTime() + 3 * 86400000) }], now, s).has("f"));
}
{
  const broken = { getItem: () => "not json", setItem: () => { throw new Error("full"); } };
  check("unreadable or full storage: works from the loaded logs", medsWithReadings(["ins"], [{ scheduleId: "ins", glucose: 90, actualTime: daysAgo(1) }], now, broken).has("ins"));
  check("no storage at all", medsWithReadings(["ins"], [{ scheduleId: "ins", glucose: 90, actualTime: daysAgo(1) }], now, null).has("ins"));
}

console.log(`\n${ok} ok, ${bad} wrong`);
process.exit(bad ? 1 : 0);
