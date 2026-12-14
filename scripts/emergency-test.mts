// Checks for app/app/emergency.ts (the Emergency card on /app and /s, 2026-12-13):
// the same numbers, links, kit list and wording as the iPhone app's card
// (PetBindr EmergencyCardView.swift, read when it can be found), and no first
// aid advice of our own. Run: node scripts/emergency-test.mts
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DISCLAIMER, POISON_LINES, POISON_LINE_DETAIL, EMERGENCY_NOTES_LIMIT, notesLength, expertLinks, expertLinksForAll,
  kitItems, kitChecked, toggleKit, KIT_KEY,
} from "../app/app/emergency.ts";
import { canDial, telHref } from "../app/app/sitter.ts";

let ok = 0, bad = 0;
const check = (label: string, cond: boolean) => { cond ? ok++ : bad++; console.log(cond ? "ok   " : "WRONG", label); };
const orgs = (s: string | null) => expertLinks(s).map((l) => `${l.organization}: ${l.page}`).join(" | ");

check("the one line", DISCLAIMER === "PetBindr doesn't give veterinary advice. In an emergency, call your vet or an emergency vet.");
check("poison lines and numbers", JSON.stringify(POISON_LINES.map((l) => [l.name, l.number])) ===
  JSON.stringify([["ASPCA Animal Poison Control", "(888) 426-4435"], ["Pet Poison Helpline", "(855) 764-7661"]]));
check("each line: 24/7, a fee may apply", POISON_LINE_DETAIL === "24/7. A fee may apply.");
check("poison lines dial", POISON_LINES.every((l) => canDial(l.number)) &&
  telHref(POISON_LINES[0].number) === "tel:8884264435" && telHref(POISON_LINES[1].number) === "tel:8557647661");

check(`dog: Red Cross first, plants list (${orgs("Dog")})`, orgs("Dog") ===
  "American Red Cross: Pet first aid | AVMA: First aid tips for pet owners | ASPCA Animal Poison Control: Poison control | ASPCA Animal Poison Control: Toxic and non-toxic plants | Pet Poison Helpline: Pet Poison Helpline");
check("cat: as dog", orgs("Cat") === orgs("Dog"));
check(`horse: AAEP first, plants list (${orgs("Horse")})`, orgs("Horse") ===
  "AAEP: Horse owner resources | AVMA: First aid tips for pet owners | ASPCA Animal Poison Control: Poison control | ASPCA Animal Poison Control: Toxic and non-toxic plants | Pet Poison Helpline: Pet Poison Helpline");
for (const s of ["Rabbit", "Snake", "Bird", "Fish", "Goat", "Chicken", "Other", null]) {
  check(`${s}: AVMA and the two poison lines only`, orgs(s) ===
    "AVMA: First aid tips for pet owners | ASPCA Animal Poison Control: Poison control | Pet Poison Helpline: Pet Poison Helpline");
}
check("every link is https", ["Dog", "Horse", null].flatMap(expertLinks).every((l) => l.url.startsWith("https://")));
const both = expertLinksForAll(["Rabbit", "Dog"]);
check("a link for a rabbit and a dog: each page once", both.length === 5 && new Set(both.map((l) => l.url)).size === 5 &&
  both[0].organization === "AVMA" && both.some((l) => l.organization === "American Red Cross"));
check("no pets: the every-pet list", expertLinksForAll([]).length === 3);

const dogKit = kitItems("Dog");
check(`kit: 20 items for a dog (${dogKit.length})`, dogKit.length === 20);
check("kit: prescribed medicines last", dogKit.at(-1)!.id === "prescribed");
check("kit: horse items for a horse, before the last", kitItems("Horse").length === 21 && kitItems("Horse").at(-2)!.id === "horse");
check("kit: horse items when any pet on a link is a horse", kitItems(["Dog", "Horse"]).some((i) => i.id === "horse"));
check("kit: ids are unique", new Set(kitItems("Horse").map((i) => i.id)).size === 21);

// Ticks kept in the browser, the app's way (sorted, comma-separated)
const m = new Map<string, string>();
const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
check("nothing ticked at first", kitChecked(store).size === 0);
toggleKit(store, "tape"); toggleKit(store, "gauze");
check("two ticks kept, sorted", m.get(KIT_KEY) === "gauze,tape" && kitChecked(store).has("tape"));
toggleKit(store, "tape");
check("untick", m.get(KIT_KEY) === "gauze");
check("a blocked store: no throw", kitChecked({ getItem: () => { throw new Error("blocked"); }, setItem: () => {} }).size === 0 &&
  toggleKit({ getItem: () => null, setItem: () => { throw new Error("full"); } }, "tape").has("tape"));
check("no store: empty", kitChecked(null).size === 0);

check("notes limit as the app", EMERGENCY_NOTES_LIMIT === 2000);
check("counted as the rules and the app: UTF-16 units", notesLength("abc漢") === 4 && notesLength("🐶") === 2 && notesLength("👨‍👩‍👧") === 8);

// No first aid advice of PetBindr's own: no doses, steps or diagnoses in the shown text
// (The one line itself says "doesn't give", so it's left out here)
const shown = [POISON_LINE_DETAIL, ...kitItems("Horse").map((i) => i.name),
  ...["Dog", "Horse", null].flatMap(expertLinks).flatMap((l) => [l.organization, l.page])].join("\n");
check("no doses, amounts or how-to words", !/\b(\d+\s?(mg|ml|cc|tsp|tbsp)|give|induce|vomit|apply pressure|press|wait|dose|minutes)\b/i.test(shown));

// The app's card: same wording, numbers and addresses
const here = dirname(fileURLToPath(import.meta.url));
const swiftPath = [process.env.PETBINDR_APP && join(process.env.PETBINDR_APP, "PetBindr/EmergencyCardView.swift"),
  join(process.cwd(), "PetBindr/EmergencyCardView.swift"), join(here, "../../PetBindr/PetBindr/EmergencyCardView.swift")]
  .find((p) => p && existsSync(p));
if (!swiftPath) {
  console.log("skip  the app's EmergencyCardView.swift wasn't found (set PETBINDR_APP to the app folder)");
} else {
  const swift = readFileSync(swiftPath, "utf8");
  const missing = [DISCLAIMER, POISON_LINE_DETAIL, ...POISON_LINES.flatMap((l) => [l.name, l.number]),
    ...kitItems("Horse").map((i) => i.name), ...["Dog", "Horse", null].flatMap(expertLinks).flatMap((l) => [l.organization, l.page, l.url]),
    "Allergies, what your vet told you, where the carrier is: anything a sitter should know in an emergency.",
    "No emergency notes yet.", "Co-owners and sitters see these notes.", "These open each organization's own website.",
    "Call for Help", "First Aid from the Experts", "Emergency Notes", "First Aid Kit", "Your Vet", "Emergency Vet", "Backup Emergency Vet",
    "Call buttons, notes, first aid kit"].filter((s) => !swift.includes(`"${s}"`));
  check(`every line is the app's word for word (${missing.join(" / ") || "all found"})`, missing.length === 0);
  const appIds = [...swift.matchAll(/Item\(id: "(\w+)"/g)].map((x) => x[1]);
  check("kit ids as the app's, in its order", JSON.stringify(appIds.filter((i) => i !== "horse")) ===
    JSON.stringify(kitItems("Dog").map((i) => i.id)));
}

console.log(`${ok} ok, ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
