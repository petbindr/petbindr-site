// Checks for app/s/emergencyCopy.ts (list 76 #8): the sitter link keeps a copy of its
// Emergency card, and only that, for opening with no signal; the copy goes away when the
// link stops working, after its end date and after 30 days. Also checks that the page
// uses it (SitterLinkView.tsx: saved on each load, dropped on a link that no longer works,
// shown when a load fails) and registers its worker.
// Run: node scripts/emergency-copy-test.mts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { emergencyCopyOf, saveCopy, readCopy, dropCopy, copyKey, cardVets, COPY_MAX_AGE_MS, sweepCopies } from "../app/s/emergencyCopy.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };

const memory = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
};
const NOW = Date.parse("2026-12-13T20:00:00Z");
const LINK = "A".repeat(43);

// A link's answer, with much more than the card shows
const data = {
  state: "active", sitterName: "Sam", ownerName: "Jordan Lee", ownerPhone: "859-555-0000", timeZone: "America/Los_Angeles",
  endDate: "2026-12-20", now: "2026-12-13T20:00:00Z", homeAccess: true, notes: "Trip notes",
  emergencyContacts: [{ name: "Pat", relationship: "Neighbor", phone: "859-555-1111" }],
  pets: [
    { id: "p1", name: "Biscuit", species: "Dog", breed: "Lab", birthday: "2020-01-01", photo: "data:image/jpeg;base64,AAAA", emergencyNotes: "  Allergic to chicken  ",
      feeding: { foodName: "Kibble" }, medications: [{ name: "Apoquel" }], allergies: [{ name: "Chicken" }], quirks: "q", notes: "n", routines: { walk: "7am" },
      microchip: { number: "123" }, today: [{ id: "t" }], reminders: [], medicationPhotos: { m: "x" },
      vets: [{ role: "Regular vet", name: "Oak Vet", vetName: "Dr A", phone: "859-555-2222", address: "1 Main St" },
             { role: "Emergency vet", name: "Night Vet", vetName: null, phone: "859-555-3333", address: null }] },
    { id: "p2", name: "Mochi", species: "Cat", breed: null, birthday: null, photo: null, emergencyNotes: null,
      feeding: null, medications: null, allergies: null, quirks: null, notes: null, routines: null, today: [],
      vets: [{ role: "Emergency vet", name: "Night Vet", vetName: null, phone: "859-555-3333", address: null }] },
  ],
};

const copy = emergencyCopyOf(data, NOW);
check("vets: emergency first, then regular, each once", JSON.stringify(copy.vets.map((v) => v.name)) === JSON.stringify(["Night Vet", "Oak Vet"]));
check("vets: what the card shows (name, role, address, phone)", JSON.stringify(copy.vets[1]) === JSON.stringify({ name: "Oak Vet", role: "Regular vet", address: "1 Main St", phone: "859-555-2222" }));
check("contacts kept", JSON.stringify(copy.contacts) === JSON.stringify([{ name: "Pat", relationship: "Neighbor", phone: "859-555-1111" }]));
check("pets: id, name, species, trimmed notes only", JSON.stringify(copy.pets) === JSON.stringify([
  { id: "p1", name: "Biscuit", species: "Dog", emergencyNotes: "Allergic to chicken" }, { id: "p2", name: "Mochi", species: "Cat", emergencyNotes: null }]));
const text = JSON.stringify(copy);
for (const secret of ["Kibble", "Apoquel", "Chicken\"", "Trip notes", "859-555-0000", "Jordan", "Sam", "base64", "123", "7am", "homeAccess", "Lab"]) {
  check(`not kept: ${secret}`, !text.includes(secret));
}
check("expires two days after the end date", copy.expiresAt === Date.parse("2026-12-22T00:00:00Z"));
check("end date as the server sends it (ISO time): two days after", emergencyCopyOf({ ...data, endDate: "2026-12-20T07:59:59.999Z" }, NOW).expiresAt === Date.parse("2026-12-22T07:59:59.999Z"));
check("unreadable end date: 30 days", emergencyCopyOf({ ...data, endDate: "soon" }, NOW).expiresAt === NOW + COPY_MAX_AGE_MS);
check("no end date (helper link): 30 days", emergencyCopyOf({ ...data, endDate: null }, NOW).expiresAt === NOW + COPY_MAX_AGE_MS);
check("an end date far off: still 30 days at most", emergencyCopyOf({ ...data, endDate: "2027-06-01" }, NOW).expiresAt === NOW + COPY_MAX_AGE_MS);
check("cardVets with no vets", cardVets([{ vets: null }]).length === 0);

const s = memory();
saveCopy(s, LINK, copy);
check("saved under the link's key", s.m.has(copyKey(LINK)) && copyKey(LINK) === `petbindr-link-emergency:${LINK}`);
check("read back the same", JSON.stringify(readCopy(s, LINK, NOW + 1000)) === text);
check("another link's copy is its own", readCopy(s, "B".repeat(43), NOW) === null);
check("past its time: none, and deleted", readCopy(s, LINK, copy.expiresAt) === null && !s.m.has(copyKey(LINK)));
saveCopy(s, LINK, copy);
dropCopy(s, LINK);
check("dropped (the link answered it no longer works)", readCopy(s, LINK, NOW) === null);
s.m.set(copyKey(LINK), "{not json");
check("unreadable: none, and deleted", readCopy(s, LINK, NOW) === null && !s.m.has(copyKey(LINK)));
s.m.set(copyKey(LINK), JSON.stringify({ v: 2, savedAt: NOW, expiresAt: NOW + 1, pets: [], vets: [], contacts: [] }));
check("another shape: none", readCopy(s, LINK, NOW) === null);
s.m.set(copyKey(LINK), JSON.stringify({ ...copy, savedAt: NOW + 3600_000 }));
check("saved in the future (clock moved back a lot): none", readCopy(s, LINK, NOW) === null);
const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("blocked"); } };
saveCopy(blocked, LINK, copy); dropCopy(blocked, LINK);
check("storage blocked or full: no copy, no error", readCopy(blocked, LINK, NOW) === null && readCopy(null, LINK, NOW) === null);

// Review fl76 iii-4: a save that fails leaves no older copy behind
const half = memory();
saveCopy(half, LINK, copy);
saveCopy({ ...half, setItem: () => { throw new Error("full"); } }, LINK, { ...copy, savedAt: NOW + 5 });
check("a failed save drops the older copy (it may list what the owner removed)", readCopy(half, LINK, NOW) === null);

// Review fl76 iii-3: every link's copy past its time goes on any /s visit, not only the one opened
const listed = () => { const b = memory(); return { ...b, get length() { return b.m.size; }, key: (i: number) => [...b.m.keys()][i] ?? null }; };
const many = listed();
const L2 = "B".repeat(43), L3 = "C".repeat(43);
saveCopy(many, LINK, copy);
saveCopy(many, L2, { ...copy, expiresAt: NOW - 1 });
many.m.set(copyKey(L3), "{not json");
many.m.set("petbindr-pending-checkoffs", "[]");
sweepCopies(many, NOW);
check("sweep: expired and unreadable copies of other links deleted", !many.m.has(copyKey(L2)) && !many.m.has(copyKey(L3)));
check("sweep: a live copy and other keys stay", many.m.has(copyKey(LINK)) && many.m.has("petbindr-pending-checkoffs"));
sweepCopies(null, NOW);
sweepCopies({ ...memory(), get length(): number { throw new Error("blocked"); }, key: () => null }, NOW);
check("sweep: blocked storage, no error", true);

// The page uses it as described (a wiring check: the browser check is in the NOTES entry)
const here = dirname(fileURLToPath(import.meta.url));
const view = readFileSync(join(here, "../app/s/SitterLinkView.tsx"), "utf8");
check("page: saves the copy on each active load", /fresh\.state === "active"\) saveCopy\(linkStorage\(\), link, emergencyCopyOf\(fresh, Date\.now\(\)\)\)/.test(view));
check("page: drops it when the link answers it no longer works", /else dropCopy\(linkStorage\(\), link\)/.test(view));
check("page: a failed load with a copy shows the saved card", /readCopy\(linkStorage\(\), token, Date\.now\(\)\)/.test(view) && view.includes("<SavedEmergency"));
check("page: sweeps every link's old copies on each visit", /sweepCopies\(linkStorage\(\), Date\.now\(\)\)/.test(view));
check("page: a slow first load shows the saved card too (it's replaced once loaded)", view.includes("(loadError || slowLoad) && token ? readCopy(") && /setTimeout\(\(\) => setSlowLoad\(true\), SLOW_LOAD_MS\)/.test(view));
check("page: registers /s-sw.js for /s", view.includes(`keepForOffline("/s-sw.js", "/s")`));
const signedIn = readFileSync(join(here, "../app/app/SignedIn.tsx"), "utf8");
const petPage = readFileSync(join(here, "../app/app/PetPage.tsx"), "utf8");
check("/app: keeps every on-demand screen's files (the pet page, its Emergency card) for offline",
  signedIn.includes(`keepForOffline("/app-sw.js", "/app", todayParts)`) && signedIn.includes(`import("./PetPage").then((m) => Promise.allSettled(m.petPageParts()))`)
  && /petPageParts = [^;]*import\("\.\/EmergencyCard"\)/.test(petPage));

console.log(`${ok} ok, ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
