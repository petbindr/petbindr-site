// /app's screens loaded on demand (list 76 #10): each file that loads parts on demand
// (`dynamic(() => import("./X"))`) also lists every one of them in its parts list
// (SignedIn's todayParts, PetPage's petPageParts), which SignedIn loads for the offline
// copy once the service worker is in control (offlineFiles.ts, list 76 #8). Listed in a
// file of their own they could be different files (webpack splits a screen per importer):
// with no signal that screen would show "This page couldn't load". And no file imports a
// screen the ordinary way (that would put it back into the importer's file).
// Run: node scripts/app-screens-test.mts
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const dir = join(dirname(fileURLToPath(import.meta.url)), "../app/app");
const read = (f: string) => readFileSync(join(dir, f), "utf8");

/** The `./X` names imported inside `const|export const <name> = ... ];` */
function partsList(src: string, name: string): Set<string> {
  const m = new RegExp(`const ${name} = [\\s\\S]*?\\n\\];`).exec(src);
  return new Set(m ? [...m[0].matchAll(/import\("\.\/(\w+)"\)/g)].map((x) => x[1]) : []);
}
const lists: Record<string, string> = { "SignedIn.tsx": "todayParts", "PetPage.tsx": "petPageParts" };
const screens = new Set<string>();
for (const f of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
  const src = read(f);
  const dyn = new Set([...src.matchAll(/dynamic\(\(\) => import\("\.\/(\w+)"\)/g)].map((m) => m[1]));
  if (!dyn.size) continue;
  const list = lists[f];
  check(`${f} loads parts on demand and has a parts list`, !!list);
  if (!list) continue;
  const parts = partsList(read(f), list);
  for (const d of dyn) { screens.add(d); check(`${f}: ./${d} is in ${list} (kept for offline)`, parts.has(d)); }
}
for (const f of ["PetPage", "EmergencyCard", "EditRecord", "CareEditor", "AddToRecord", "HealthEditors", "History", "HealthSummary", "SitterMode", "VisitReports", "AccountCard", "SitterLinkMaker"]) {
  check(`${f} is loaded on demand`, screens.has(f));
}
for (const f of readdirSync(dir).filter((f) => /\.tsx?$/.test(f))) {
  for (const m of read(f).matchAll(/^import (?!type )[^;]*from "\.\/(\w+)";$/gm)) {
    if (screens.has(m[1])) check(`${f} doesn't import ${m[1]} the ordinary way (types only)`, false);
  }
}
// Review fl76 iii-1: a part that can't load (no signal, not kept) says so in its place; a failed
// import with no fallback reached no error boundary and took the whole of /app down
for (const f of ["SignedIn.tsx", "PetPage.tsx"]) {
  for (const m of read(f).matchAll(/dynamic\(\(\) => import\("\.\/(\w+)"\)([^;]*)/g)) {
    check(`${f}: ./${m[1]} shows "needs a connection" if it can't load`, m[2].startsWith(".catch(notKept)") || /^\.then\(\(m\) => m\.\w+, \(\) => NeedsConnection\)/.test(m[2]));
  }
}
const offline = read("offlineFiles.ts");
check("a new worker taking control (after a deploy) gets the keep list again (review fl76 iii-2)",
  /addEventListener\("controllerchange", \(\) => \{ void send\(\)/.test(offline));
const signedIn = read("SignedIn.tsx");
check("SignedIn keeps them all once the worker is in control, the pet page's parts too",
  signedIn.includes(`keepForOffline("/app-sw.js", "/app", todayParts)`) && signedIn.includes(`import("./PetPage").then((m) => Promise.allSettled(m.petPageParts()))`));
check("a pet's page is still #pet/<id> (Back returns to Today)", signedIn.includes("/^#pet\\/(.+)$/.exec(window.location.hash)") && signedIn.includes(`window.addEventListener("hashchange", read)`));

console.log(`${ok} ok, ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
